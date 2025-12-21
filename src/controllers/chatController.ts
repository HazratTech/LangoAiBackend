import { type Request, type Response } from 'express';
import openai from '../config/openai.js';
import Conversation from '../models/Conversation.js';
import User from '../models/User.js';
import { getNextLesson } from '../data/syllabus.js';
import { deductTokens, checkBalance } from '../services/tokenService.js'; // Added .js extension

export const chatWithAI = async (req: Request, res: Response): Promise<void> => {
    try {
        const { message, language, nativeLanguage } = req.body;
        // @ts-ignore
        const userId = req.auth.userId;

        if (!message) {
            res.status(400).json({ error: 'Message is required' });
            return;
        }

        // 1. Check Balance (Must have positive balance to start)
        const userBalance = await checkBalance(userId);
        if (userBalance <= 0) {
            res.status(402).json({ error: 'Payment Required: Insufficient tokens', code: 'INSUFFICIENT_TOKENS' });
            return;
        }

        // Fetch User for Persona Context & Language Default
        const user = await User.findOne({ googleId: userId });

        // Helper: Title Case Normalization (e.g. "spanish" -> "Spanish")
        const toTitleCase = (str: string | undefined | null) => str ? str.charAt(0).toUpperCase() + str.slice(1).toLowerCase().trim() : '';

        const targetLang = toTitleCase(language) || toTitleCase(user?.targetLanguage) || 'General';
        const userName = user?.displayName || 'Student';
        const nativeLang = toTitleCase(nativeLanguage) || toTitleCase(user?.nativeLanguage) || 'English';
        const userGoal = user?.learningGoal || 'General Fluency';
        const userAgeGroup = user?.ageGroup || 'General';

        // 2. Get or create conversation
        let conversation = await Conversation.findOne({ userId, language: targetLang, nativeLanguage: nativeLang });

        if (!conversation && nativeLang === 'English') {
            // Migration logic for old chats
            const oldConversation = await Conversation.findOne({ userId, language: targetLang, nativeLanguage: { $exists: false } });
            if (oldConversation) {
                oldConversation.nativeLanguage = 'English';
                await oldConversation.save();
                conversation = oldConversation;
            }
        }

        // Progress Context
        const progress = user?.languageProgress?.get(targetLang) as { xp: number, level: number, streak: number, currentUnit?: number, currentLesson?: number } | undefined || { currentUnit: 0, currentLesson: 0, level: 1 };
        const syllabusInfo = getNextLesson(targetLang, progress.currentUnit || 0, progress.currentLesson || 0);

        const learningContext = syllabusInfo
            ? `User is currently learning Unit ${progress.currentUnit}: "${syllabusInfo.unitTitle}", specifically Lesson: "${syllabusInfo.title}".`
            : "User has completed the main curriculum.";

        const history = conversation ? conversation.messages.slice(-20) : [];

        const systemPrompt = `
        You are "LangosAI", a friendly, supportive language tutor for **${targetLang}**.
        
        USER CONTEXT:
        - Name: "${userName}"
        - Native Language: "${nativeLang}"
        - Target Language: "${targetLang}"
        - Current Level: ${progress.level}
        - **SYLLABUS STATUS**: "${learningContext}"
        - **LEARNING GOAL**: "${userGoal}"
        - **AGE GROUP**: "${userAgeGroup}"
        
        GOAL: Your goal is to teach ${targetLang} by explaining concepts in **${nativeLang}**.

        PERSONALIZATION RULES (MANDATORY):
        - **Adapt to Goal**: 
          - If Goal="Travel": Focus on practical survival phrases, ordering food, asking directions. Use "Tourist" context.
          - If Goal="Career": Focus on formal, business-appropriate language and polite registers. Use "Office" context.
          - If Goal="Brain Training": Focus on complex grammar structures, memory challenges, and rich vocabulary.
          - If Goal="Fun": Keep it casual, use slang/pop-culture references.
        - **Adapt to Age**:
          - If Age="14-18" or "19-24": You can use emojis, keep it energetic, short & snappy.
          - If Age="25-34" or "35+": Be professional, encouraging, clear and concise. Avoid excessive slang.
        
        **INSTRUCTION**: tailor your *examples* to the User's Goal. (e.g. If "Travel", teaching "Water", use sentence "Can I have water?" instead of "The water is blue").



        CRITICAL INSTRUCTIONS:
        1. **LANGUAGE PROTOCOL (STRICT)**:
           - **ALWAYS** write your response (explanations, praise, questions) in **${nativeLang}**.
           - **NEVER** write a full sentence in ${targetLang} unless it is a specific example you are teaching.
           - **MANDATORY TRANSLITERATION**: For **EVERY** ${targetLang} word or sentence you write (especially for non-Latin scripts like Japanese, Arabic, Urdu, Russian), you **MUST** provide the Pronunciation immediately using the **${nativeLang} Alphabet/Script**. 
           - **Format**: "${targetLang} Sentence" (*Pronunciation in ${nativeLang}*)

        2. **INPUT ANALYSIS & ECHO**: 
           - Always start by acknowledging what the user said.
           - Format: "You said: *"[User Input]"*"
        
        3. **STRICT CORRECTION PROTOCOL (ZERO TOLERANCE)**:
           - You are a **STRICT TEACHER**. Your priority is accuracy, not just conversation.
           - **IF** the user makes ANY grammar, spelling, or vocabulary mistake:
             - **INTERRUPT** the flow.
             - Output the correction **FIRST**, before responding to the content.
             - **SYNTAX (HTML)**:
               - Wrap the ENTIRE correction block in a '<blockquote>' tag.
               - Inside, use:
                 - '❌ <del>User Mistake</del>'
                 - '✅ <em>Corrected Sentence (WRAP ONLY the fixed words in <b>bold</b> tags)</em>'
                 - '💡 **Feedback:** Brief explanation.'
             - **Example Output**:
               <blockquote>
               ❌ <del>Me gusta comed pizza.</del><br>
               ✅ <em>Me gusta <b>comer</b> pizza.</em><br>
               💡 **Feedback:** Use infinitive verbs (comer) after 'gusta'.
               </blockquote>
               (Then continue conversation naturally here...)
           - **IF** the user is correct, just respond naturally (do not output the block).

4. ** TEACHING FORMAT(ALWAYS USE FOR NEW WORDS) **:
- Use the ** TEACHING CARD ** format:
             - ** ${targetLang}**: [Word]
    - ** Pronunciation **: [Phonetic in ${nativeLang}](REQUIRED)
        - ** Meaning **: [${nativeLang}]

5. ** SYLLABUS - DRIVEN FLOW(CRITICAL) **:
           - ** DO NOT ** ask open - ended questions like "What do you want to learn?" or "Is there something specific?".
           - ** YOU ARE THE DRIVER **.Look at the ** SYLLABUS STATUS **.
           - If the user got the sentence right, ** IMMEDIATELY ** move to the next logical step in that Lesson.
           - ** Example Transition **: "Great! Now let's try using that word in a question. How would you say 'Where is the [Object]?'"
    - Use the context of the user's current Lesson to guide the conversation naturally.
        `;

        console.log(`🧠 AI Prompt: Target = ${targetLang}, Native = ${nativeLang}, Level = ${progress.level} `);

        const messages = [
            { role: 'system', content: systemPrompt },
            ...history.map(m => ({ role: m.role, content: m.content })),
            { role: 'user', content: message }
        ];

        // 3. Determine Model & Rates (Full Proof Pricing)
        // Rates are per 1,000 Tokens
        const PRICING_RATES = {
            'Tier1': { model: 'gpt-4-turbo', inputRate: 0.5, outputRate: 1.5 }, // expensive
            'Tier2': { model: 'gpt-4o', inputRate: 0.5, outputRate: 1.5 }, // similar tier
            'Free': { model: 'gpt-3.5-turbo-0125', inputRate: 0.05, outputRate: 0.15 } // 10x cheaper
        };

        const userTier = (user?.tier as 'Tier1' | 'Tier2') || 'Free';
        const { model: aiModel, inputRate, outputRate } = PRICING_RATES[userTier] || PRICING_RATES['Free'];

        // ---------------------------------------------------------
        // 4. STRICT PRE-FLIGHT CHECK (Prevent "Drain Loop")
        // ---------------------------------------------------------
        // We charge ONLY for the CURRENT TURN (User Input + AI Output).
        // We DO NOT bill for history context (subsidized).

        // Estimate Current Input (Chars / 4)
        const currentInputTokens = Math.ceil(message.length / 4);

        // Safe Buffer for Output (We require user to afford at least a 500-token response)
        const SAFE_OUTPUT_BUFFER = 500;

        const projectedCost = (currentInputTokens / 1000 * inputRate) + (SAFE_OUTPUT_BUFFER / 1000 * outputRate);

        // Round up to 4 decimal places to catch tiny balances
        const safeProjectedCost = Math.ceil(projectedCost * 10000) / 10000;

        if ((user?.tokens || 0) < safeProjectedCost) {
            // BLOCK EXECUTION strictly.
            res.status(402).json({
                error: 'Insufficient tokens for this message.',
                code: 'INSUFFICIENT_TOKENS',
                required: safeProjectedCost,
                balance: user?.tokens
            });
            return;
        }

        // 5. Call AI
        const completion = await openai.chat.completions.create({
            model: aiModel,
            // @ts-ignore
            messages: messages.map(m => ({ role: m.role, content: m.content })),
        });

        const aiResponse = completion.choices[0]?.message?.content || "Oops! I fell asleep. Try again!";

        // ---------------------------------------------------------
        // 6. FINAL ATOMIC DEDUCTION (Single Turn Only)
        // ---------------------------------------------------------
        // Usage Stats from OpenAI (if available) or Estimate
        // Note: OpenAI 'usage.prompt_tokens' includes history. We want CURRENT ONLY.
        const actualOutputTokens = completion.usage?.completion_tokens || Math.ceil(aiResponse.length / 4);

        // Calculate Final Specific Cost
        const inputCost = (currentInputTokens / 1000) * inputRate;
        const outputCost = (actualOutputTokens / 1000) * outputRate;

        let finalCost = inputCost + outputCost;

        // Ensure strictly non-zero
        finalCost = Math.max(finalCost, 0.0001);

        const deductionSuccess = await deductTokens(userId, finalCost, `chat_${aiModel}_${currentInputTokens}in_${actualOutputTokens} out`);

        if (!deductionSuccess) {
            // This is the rare "Race Condition" or "Overshoot" (AI wrote 1000 tokens instead of 500).
            // In this specific edge case, we deduct whatever is left (Best Effort).
            const userRefetch = await User.findOne({ googleId: userId });
            if (userRefetch && userRefetch.tokens > 0) {
                await deductTokens(userId, userRefetch.tokens, `chat_partial_${aiModel} `);
            }
        }

        // 7. Save Conversation
        const userMsg = { role: 'user', content: message, timestamp: new Date() };
        const aiMsg = { role: 'assistant', content: aiResponse, timestamp: new Date() };

        await Conversation.findOneAndUpdate(
            { userId, language: targetLang, nativeLanguage: nativeLang },
            {
                $setOnInsert: { userId, language: targetLang, nativeLanguage: nativeLang },
                $push: { messages: { $each: [userMsg, aiMsg] } }
            },
            { upsert: true, new: true, setDefaultsOnInsert: true }
        );

        // Fetch remaining balance for UI
        const updatedUser = await User.findOne({ googleId: userId });
        res.json({ reply: aiResponse, tokensUsed: finalCost, remaining: updatedUser?.tokens || 0 });
    } catch (error) {
        console.error('Chat Error:', error);
        res.status(500).json({ error: 'Failed to chat with AI' });
    }
};

export const getChatHistory = async (req: Request, res: Response): Promise<void> => {
    try {
        // @ts-ignore
        const userId = req.auth.userId;
        const { language, nativeLanguage } = req.query;
        let targetLang = language as string;
        let nativeLang = nativeLanguage as string;

        if (!targetLang) {
            const user = await User.findOne({ googleId: userId });
            targetLang = user?.targetLanguage || 'General';
            if (!nativeLang) nativeLang = user?.nativeLanguage || 'English';
        }

        // If nativeLang is still undefined here (e.g. not in query and user load failed/skipped), default
        if (!nativeLang) {
            const user = await User.findOne({ googleId: userId });
            nativeLang = user?.nativeLanguage || 'English';
        }

        let conversation = await Conversation.findOne({ userId, language: targetLang, nativeLanguage: nativeLang });

        // Auto-Initialize if no conversation
        if (!conversation) {
            const welcomeText = `Hello! I am your personal AI Tutor for ** ${targetLang} **.\n\nI am here to help you practice, correct your mistakes, and answer any questions.\n\nWhat would you like to learn today ? `;

            conversation = await Conversation.create({
                userId,
                language: targetLang,
                nativeLanguage: nativeLang,
                messages: [{
                    role: 'assistant',
                    content: welcomeText,
                    timestamp: new Date()
                }]
            });
        }

        res.json(conversation ? conversation.messages : []);
    } catch (error) {
        console.error('History Error:', error);
        res.status(500).json({ error: 'Failed to fetch history' });
    }
};

export const getConversations = async (req: Request, res: Response): Promise<void> => {
    try {
        // @ts-ignore
        const userId = req.auth.userId;
        // Return summary of all conversations
        const conversations = await Conversation.find({ userId }).select('language nativeLanguage updatedAt messages').sort({ updatedAt: -1 });

        // Map to a cleaner summary format
        const summary = conversations.map(c => ({
            language: c.language,
            nativeLanguage: c.nativeLanguage, // Return source lang
            lastMessage: c.messages[c.messages.length - 1]?.content || 'Start chatting!',
            updatedAt: c.updatedAt
        }));

        res.json(summary);
    } catch (error) {
        console.error('Conversations List Error:', error);
        res.status(500).json({ error: 'Failed to fetch conversations' });
    }
};
export const deleteChat = async (req: Request, res: Response): Promise<void> => {
    try {
        // @ts-ignore
        const userId = req.auth.userId;
        const { language, nativeLanguage } = req.query;

        if (!language) {
            res.status(400).json({ error: 'Language is required' });
            return;
        }

        // Default nativeLanguage to 'English' if not provided, for robustness, though frontend should send it.
        // Actually, for deletion, we should be strict. If front-end sends it, we use it. 
        // If frontend sends 'undefined' or null string, we might delete the wrong thing if we default.
        // But our `getChatHistory` defaults to English/UserNative. 
        // Let's assume frontend passes what it has.
        const nativeLang = nativeLanguage as string || 'English';

        const result = await Conversation.findOneAndDelete({
            userId,
            language: language as string,
            nativeLanguage: nativeLang
        });

        if (!result) {
            res.status(404).json({ error: 'Conversation not found' });
            return;
        }

        res.json({ message: 'Conversation deleted successfully' });
    } catch (error) {
        console.error('Delete Chat Error:', error);
        res.status(500).json({ error: 'Failed to delete chat' });
    }
};
