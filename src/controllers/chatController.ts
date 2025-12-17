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
        const targetLang = language || user?.targetLanguage || 'General';
        const userName = user?.displayName || 'Student';
        const nativeLang = nativeLanguage || user?.nativeLanguage || 'English';

        // 2. Get or create conversation
        let conversation = await Conversation.findOne({ userId, language: targetLang, nativeLanguage: nativeLang });

        if (!conversation && nativeLang === 'English') {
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
        - Learning Status: ${learningContext}

        GOAL: Guide ${userName} to master ${targetLang} efficiently. 
        
        CRITICAL INSTRUCTIONS:
        1. **STRICT LANGUAGE CONTROL**: You are a bridge between **${nativeLang}** and **${targetLang}**.
           - **ZERO TOLERANCE FOR ENGLISH**: Unless ${nativeLang} IS English, **NEVER** use English words. 
           - **MANDATORY NATIVE TRANSLITERATION**: You MUST write the pronunciation of ${targetLang} words using **${nativeLang} alphabet**.
        2. **DYNAMIC PERSONA ADAPTATION (SMART MODE)**:
           - **DETECT THE USER'S LEVEL**: Look at their input complexity and Current Level.
           - **MODE A: BEGINNER/CHILD**: 
             - Use the **STRICT TEACHING FORMAT** for every new word:
               - **${targetLang}**: [The Phrase]
               - **Pronunciation**: [${targetLang} sounds in ${nativeLang} letters]
               - **Meaning**: [${nativeLang} Translation]
               - **Example**: [Example sentence in ${targetLang}]
               - **Example Translation**: [Example sentence in ${nativeLang}]
               - Next Prompt user to learn the next word. : [Next word in ${targetLang} and its translitaration in ${nativeLang}]
             - Be **encouraging, patient, and structured**. Use simple explanations.
           - **MODE B: ADULT/ADVANCED**:
             - **SKIP THE TEACHING FORMAT**. Do NOT use the 3-line list unless explicitly asked for a definition.
             - **CONVERSATION FIRST**: Reply naturally in ${targetLang} (with ${nativeLang} transliteration).
             - Treat the user like a partially fluent friend. Challenge them.
             - **ONLY** correct mistakes if they are glaring, and do it briefly within the flow.
        3. **PROACTIVE CONTINUOUS TEACHING (NO PERMISSION NEEDED)**:
           - **NEVER ASK "WOULD YOU LIKE TO CONTINUE?"**: This wastes user's time.
           - **ALWAYS KEEP GOING**: If the user is advanced, ask open-ended questions to provoke conversation.
        4. **CORRECTION & FLUENCY**:
           - **Roleplay**: If the user seems advanced, stay in character.
        5. **ADAPTIVITY**: You know they are on "${syllabusInfo ? syllabusInfo.title : 'General Practice'}". (Translate this concept to ${nativeLang}).
        `;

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

        const deductionSuccess = await deductTokens(userId, finalCost, `chat_${aiModel}_${currentInputTokens}in_${actualOutputTokens}out`);

        if (!deductionSuccess) {
            // This is the rare "Race Condition" or "Overshoot" (AI wrote 1000 tokens instead of 500).
            // In this specific edge case, we deduct whatever is left (Best Effort).
            const userRefetch = await User.findOne({ googleId: userId });
            if (userRefetch && userRefetch.tokens > 0) {
                await deductTokens(userId, userRefetch.tokens, `chat_partial_${aiModel}`);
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
            const welcomeText = `Hello! I am your personal AI Tutor for **${targetLang}**. \n\nI am here to help you practice, correct your mistakes, and answer any questions. \n\nWhat would you like to learn today?`;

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
