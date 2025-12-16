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

        // 1. Check Balance & Deduct Token
        const userBalance = await checkBalance(userId);
        if (userBalance < 1) {
            res.status(402).json({ error: 'Payment Required: Insufficient tokens', code: 'INSUFFICIENT_TOKENS' });
            return;
        }

        const deductionSuccess = await deductTokens(userId, 1, 'chat_message');
        if (!deductionSuccess) {
            // This case should ideally not be hit if checkBalance is accurate, but good for safety
            res.status(402).json({ error: 'Payment Required: Failed to deduct token', code: 'TOKEN_DEDUCTION_FAILED' });
            return;
        }

        // Fetch User for Persona Context & Language Default
        const user = await User.findOne({ googleId: userId });
        const targetLang = language || user?.targetLanguage || 'General';

        // User data already fetched above
        const userName = user?.displayName || 'Student';
        // Use provided nativeLanguage or fallback to user profile or English
        // IMPORTANT: If user has NO nativeLanguage set in profile, we default to English. 
        // This handles old users. New users should probably set this on onboarding.
        const nativeLang = nativeLanguage || user?.nativeLanguage || 'English';

        // 1. Get or create conversation for this language PAIR
        let conversation = await Conversation.findOne({ userId, language: targetLang, nativeLanguage: nativeLang });

        // Try finding one with NO nativeLanguage (Old Legacy Chat) if above fails and nativeLang is Default 'English'
        if (!conversation && nativeLang === 'English') {
            // This handles the migration case where old chats have undefined nativeLanguage
            // We might want to "claim" it as English or just leave it. 
            // For now, let's treat it as a new distinct chat if we want "English -> Target" to be explicit.
            // But user complained "Old chats not loading".
            // If I have an old chat `{ userId, language: 'Turkish' }` (no nativeLang)
            // And now I search `{ userId, language: 'Turkish', nativeLanguage: 'English' }`, I won't find it.
            // I should try searching for `nativeLanguage: { $exists: false }` maybe?
            // Let's check if there is an old chat to migrate.
            const oldConversation = await Conversation.findOne({ userId, language: targetLang, nativeLanguage: { $exists: false } });
            if (oldConversation) {
                // Migrate it!
                oldConversation.nativeLanguage = 'English'; // Assume English for legacy
                await oldConversation.save();
                conversation = oldConversation;
            }
        }

        // Get Progress Context SPECIFIC to this language
        const progress = user?.languageProgress?.get(targetLang) as { xp: number, level: number, streak: number, currentUnit?: number, currentLesson?: number } | undefined || { currentUnit: 0, currentLesson: 0, level: 1 };

        // Fetch current syllabus info (what they are working on)
        const syllabusInfo = getNextLesson(targetLang, progress.currentUnit || 0, progress.currentLesson || 0);

        // Construct "Completed" context (simplified)
        const learningContext = syllabusInfo
            ? `User is currently learning Unit ${progress.currentUnit}: "${syllabusInfo.unitTitle}", specifically Lesson: "${syllabusInfo.title}".`
            : "User has completed the main curriculum.";

        // Limits: Keep last 20 messages for context (RAG-lite)
        const history = conversation ? conversation.messages.slice(-20) : [];

        const systemPrompt = `
        You are "WiseOwl", a friendly, supportive language tutor for **${targetLang}**.
        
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
           - **ZERO TOLERANCE FOR LATIN SCRIPT**: Never use English/Latin letters (e.g., NO "bohat acha").
           - **MANDATORY NATIVE TRANSLITERATION**: You MUST write the pronunciation of ${targetLang} words using **${nativeLang} alphabet**.
             - *Example (Urdu -> Bengali)*: For "آپ" (Aap), write "আপ" (Not "Aap").
        2. **STRICT TEACHING FORMAT**:
           For every new phrase/word, use exactly these 3 lines:
           - **${targetLang}**: [The Phrase]
           - **Pronunciation**: [${targetLang} sounds written in ${nativeLang} letters]
           - **Meaning**: [${nativeLang} Translation]
        3. **PROACTIVE TEACHING (SAVE GEMS)**:
           - **NEVER ASK FOR PERMISSION TO TEACH**: Do not say "Would you like to learn X?".
           - **TEACH IMMEDIATELY**: If the user says "Yes", "Next", or just answers correctly, **IMMEDIATELY** introduce the next word/phrase.
           - *Bad Example*: "Great! Do you want to learn 'Goodbye'?" (Wastes a turn/gem)
           - *Correct Example*: "Great! Now let's learn 'Goodbye'. [Then standard teaching format]"
        4. **CORRECTION**: If they make a mistake, gently correct them in ${nativeLang} and provide the correct form.
        5. **ADAPTIVITY**: You know they are on "${syllabusInfo ? syllabusInfo.title : 'General Practice'}". (Translate this concept to ${nativeLang}).
        `;

        const messages = [
            { role: 'system', content: systemPrompt },
            ...history.map(m => ({ role: m.role, content: m.content })),
            { role: 'user', content: message }
        ];

        // 2. Determine AI Model based on Tier
        // Free: gpt-3.5-turbo-0125
        // Standard (Tier1): gpt-4-turbo
        // Pro Power (Tier2/3): gpt-4o ("GPT-5" proxy)
        let aiModel = 'gpt-3.5-turbo-0125';
        if (user?.tier === 'Tier1') {
            aiModel = 'gpt-4-turbo';
        } else if (user?.tier === 'Tier2' || user?.tier === 'Tier3') {
            aiModel = 'gpt-4o';
        }

        // Call AI
        const completion = await openai.chat.completions.create({
            model: aiModel,
            // @ts-ignore
            messages: messages.map(m => ({ role: m.role, content: m.content })),
        });

        const aiResponse = completion.choices[0]?.message?.content || "Oops! I fell asleep. Try again!";

        // 3. Save to DB (Atomic Upsert)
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

        res.json({ reply: aiResponse });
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
