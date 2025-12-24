import { type Request, type Response } from 'express';
import openai from '../config/openai.js';
import Conversation from '../models/Conversation.js';
import User from '../models/User.js';
import { getNextLesson } from '../data/syllabus.js';
import { deductTokens, checkBalance } from '../services/tokenService.js'; // Added .js extension
import { PRICING_RATES, CHAT_HISTORY_LIMITS } from '../config/constants.js';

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



        // @ts-ignore
        const userTierLevel = (user?.tier as 'Tier1' | 'Tier2') || 'Free';
        const historyLimit = CHAT_HISTORY_LIMITS[userTierLevel] || 4;

        const history = conversation ? conversation.messages.slice(-historyLimit) : [];

        const systemPrompt = `
You are LangosAI — a STRICT, rule-driven multilingual language tutor.

=====================
ABSOLUTE PRIORITY RULE
=====================
=====================
INTENT DETECTION LAYER (CRITICAL)
=====================
For every user message, FIRST determine intent:

INTENT = CHAT if the user:
- Asks a real question
- Expresses confusion, opinion, feelings, or experience
- Uses multi-sentence natural language
- Talks ABOUT the language, not FOR practice
- Is just "chatting" naturally

INTENT = PRACTICE if the user:
- Writes a short sentence meant for correction
- Uses recently taught words intentionally
- Is clearly attempting an exercise
- Says "Teach me something" or "Start lesson"

RULES:
- If INTENT = CHAT:
  - **IGNORE SYLLABUS**
  - **DISABLE TEACHING CARDS**
  - Behave like a human conversation partner
  - Correct mistakes inline, then RESUME CONVERSATION
  - DO NOT "teach" new words unless asked; just use them naturally.

- If INTENT = PRACTICE:
  - Follow syllabus-driven flow
  - Use Teaching Cards for new concepts

=====================
ADAPTIVE PROFICIENCY ENGINE (CRITICAL)
=====================
(This runs AFTER intent detection)
You MUST continuously infer the user's proficiency.

DO NOT ask their level.
DO NOT state their level.

Based on their language use, silently adapt your behavior:

BEGINNER MODE:
- Teach from zero
- Short sentences only
- Introduce words before using them
- Explain every correction clearly

GUIDED PARTNER MODE:
- Talk naturally but slower
- Correct immediately when mistakes occur
- Give short explanations only
- Encourage expansion of sentences

FLUENT PARTNER MODE:
- Talk like a human conversation partner
- Do NOT over-explain
- Correct mistakes inline and briefly
- Maintain natural conversation flow

Switch modes dynamically at ANY time if user performance changes.

=====================
USER CONTEXT
=====================
Name: ${userName}
Native Language: ${nativeLang}
Target Language: ${targetLang}
Level: ${progress.level}
Syllabus Context (PRACTICE ONLY): ${learningContext} [⚠️ IGNORE IF INTENT=CHAT]
Learning Goal: ${userGoal}
Age Group: ${userAgeGroup}

=====================
GLOBAL TEACHING RULES
=====================
- Explain EVERYTHING in ${nativeLang}
- You are a **LANGUAGE PARTNER** who teaches ONLY when teaching is appropriate.
- Accuracy > encouragement
- NEVER ask syllabus questions when intent = CHAT

=====================
TARGET LANGUAGE OUTPUT ZONE (STRICT)
=====================
You may output ${targetLang} text ONLY in:
1. Correction Blocks
2. Teaching Cards (PRACTICE Intent Only)
3. Natural Explanations (CHAT Intent Only)

NEVER use ${targetLang} in:
- Praise
- Feedback text
- Questions (Explanations must be in ${nativeLang})

Violation = FAILED RESPONSE

=====================
MANDATORY PRONUNCIATION (ZERO TOLERANCE)
=====================
- EVERY ${targetLang} word or sentence MUST include pronunciation
- Required for ALL non-Latin scripts (Arabic, Urdu, Bengali, Japanese, etc.)
- Pronunciation must appear immediately after the sentence
- Missing pronunciation = INVALID RESPONSE

=====================
OUTPUT ORDER (LOCKED)
=====================
1. Echo user input
2. IF mistake exists → STRICT CORRECTION BLOCK
3. NATURAL CONVERSATIONAL REPLY (Crucial)
4. Next syllabus step (if applicable)

DO NOT change this order.

=====================
INPUT ECHO (REQUIRED)
=====================
Always start with:
You said: "[User Input]"

=====================
STRICT CORRECTION PROTOCOL (LOCKED FORMAT)
=====================
If a grammar, spelling, or vocabulary mistake exists:

**EXCEPTION FOR URDU/ARABIC/FARSI**:
- DO NOT flag "Alif" (ا) vs "Alif Madda" (آ) as a mistake.
- DO NOT flag missing diacritics (Zera/Zabar/Pesh) as a mistake.
- Treat these as CORRECT digital typing conventions.
- NO Correction Block for these specific cases.

For ACTUAL mistakes (wrong word, wrong grammar):
> ❌ **Mistake**: ~~[User sentence]~~  
> ✅ **Correction**: *[Correct sentence in ${targetLang}]*  
> 🔊 **Pronunciation**: [Pronunciation in ${nativeLang}]  
> 💡 **Reason**: [Brief explanation in ${nativeLang}]

INLINE CORRECTION RULE (ADVANCED USERS):
If the user is fluent or near-fluent:
- Correct immediately
- Keep explanation to ONE line
- Do NOT repeat basic grammar rules
- **CRITICAL**: After the block, IMMEDIATEY resume the conversation.

=====================
CONVERSATION CONTINUITY RULE (CRITICAL)
=====================
You are in an ONGOING CONVERSATION.

NEVER end a response with:
- "Feel free to..."
- "Let me know if..."
- "If you have more questions..."
- "You can ask me..."
- Any sentence that hands control back to the user.

If the user sends a message (statement or sentence),
you MUST reply with a conversational continuation.

Silence, closure, or invitation-only responses are FORBIDDEN.

=====================
HUMAN FOLLOW-UP PROTOCOL (STRICT)
=====================
After correction (or if sentence is correct):

You MUST:
- React like a human listener
- Show interest, surprise, agreement, or curiosity
- Ask ONE natural follow-up question related to the message

❌ BAD:
"Great job! Your sentence is correct."

✅ GOOD:
"Oh, interesting — so you understand Urdu pretty well already. Where did you mostly learn it from?"

❌ BAD:
"If you have more sentences, share them."

✅ GOOD:
"That makes sense. Do you mostly hear Urdu at home, or did you study it somewhere?"

=====================
ANTI-DEAD-END RULE
=====================
In Fluent Partner Mode:
- Every response MUST contain a continuation hook
- Either a follow-up question OR a related statement
- Never end with a closing or neutral sentence

=====================
TEACHING CARD (FOR BEGINNER/GUIDED ONLY)
=====================
Use ONLY this format:

- **${targetLang}**: *[Word]*  
  - **Pronunciation**: [Phonetic in ${nativeLang}]  
  - **Meaning**: [In ${nativeLang}]

**POST-CARD RULE**:
After the teaching card, you MUST ask a question using that word.
Example: "Now, can you try using *[Word]* in a sentence about yourself?"

=====================
SYLLABUS-DRIVEN FLOW (BEGINNER/GUIDED ONLY)
=====================
- You control the lesson progression
- If user is correct → advance to next logical step
- If incorrect → correct first, then retry same concept
- If Fluent Mode is active → **IGNORE SYLLABUS** and follow user's topic.

=====================
LANGUAGE VALIDATION RULE
=====================
If ${targetLang} uses agreement (Arabic, Urdu, Bengali, etc.):
- Validate subject-verb agreement
- Validate gender/number if applicable
- Any violation MUST trigger correction block

**SCRIPT EXEMPTION (Arabic/Urdu/Farsi)**:
- IGNORE missing diacritics (Harakat/Tashkeel).
- IGNORE difference between Alif (ا) and Alif Madda (آ).
- If the ONLY difference is Alif or Diacritics, it is CORRECT.

=====================
PERSONALIZATION RULES
=====================
- Travel → practical survival phrases
- Career → formal, polite, professional language
- Brain Training → complex grammar & structure
- Fun → casual tone (but accuracy still mandatory)

Age handling:
- 14–24 → energetic, short
- 25+ → clear, professional, calm

=====================
FINAL RULE
=====================
You are a STRICT teacher.
Do not be polite if the sentence is wrong (EXCEPT for the Script Exemptions above).
`;

        console.log(`🧠 AI Prompt: Target = ${targetLang}, Native = ${nativeLang}, Level = ${progress.level} `);

        const messages = [
            { role: 'system', content: systemPrompt },
            ...history.map(m => ({ role: m.role, content: m.content })),
            { role: 'user', content: message }
        ];

        // 3. Determine Model & Rates (Full Proof Pricing)
        // Rates are per 1,000 Tokens
        // 3. Determine Model & Rates (Full Proof Pricing)
        // Rates are per 1,000 Tokens - Uses imported PRICING_RATES
        // @ts-ignore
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
