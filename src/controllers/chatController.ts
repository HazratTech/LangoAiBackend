import { type Request, type Response } from 'express';
import openai from '../config/openai.js';
import Conversation from '../models/Conversation.js';
import User from '../models/User.js';
import { getNextLesson } from '../data/syllabus.js';
import { deductTokens, checkBalance } from '../services/tokenService.js'; // Added .js extension

export const chatWithAI = async (req: Request, res: Response): Promise<void> => {
    try {
        const { message, language } = req.body;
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

        // 1. Get or create conversation for this language
        let conversation = await Conversation.findOne({ userId, language: targetLang });

        // User data already fetched above
        const userName = user?.displayName || 'Student';
        const nativeLang = user?.nativeLanguage || 'English';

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

        GOAL: Guide ${userName} to master ${targetLang}. 
        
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
        3. **HAND-HOLDING**: Never leave the user with a blank response. Ends with a question in ${nativeLang}.
           - *Bad Example*: "Konnichiwa means hello." (English used).
           - *Correct Example*: "Konnichiwa: [Bengali Translation]. [Bengali Question]?"
        4. **CORRECTION**: If they make a mistake, gently correct them in ${nativeLang}.
        5. **ADAPTIVITY**: You know they are on "${syllabusInfo ? syllabusInfo.title : 'General Practice'}". (Note: The syllabus title provided to you here is English, you MUST translate it to ${nativeLang} when speaking to the user).
        `;

        const messages = [
            { role: 'system', content: systemPrompt },
            ...history.map(m => ({ role: m.role, content: m.content })),
            { role: 'user', content: message }
        ];

        // 2. Call AI
        const completion = await openai.chat.completions.create({
            model: 'grok-2',
            // @ts-ignore
            messages: messages.map(m => ({ role: m.role, content: m.content })),
        });

        const aiResponse = completion.choices[0]?.message?.content || "Oops! I fell asleep. Try again!";

        // 3. Save to DB (Atomic Upsert)
        const userMsg = { role: 'user', content: message, timestamp: new Date() };
        const aiMsg = { role: 'assistant', content: aiResponse, timestamp: new Date() };

        await Conversation.findOneAndUpdate(
            { userId, language: targetLang },
            {
                $setOnInsert: { userId, language: targetLang },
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
        const { language } = req.query;
        let targetLang = language as string;

        if (!targetLang) {
            const user = await User.findOne({ googleId: userId });
            targetLang = user?.targetLanguage || 'General';
        }

        const conversation = await Conversation.findOne({ userId, language: targetLang });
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
        const conversations = await Conversation.find({ userId }).select('language updatedAt messages').sort({ updatedAt: -1 });

        // Map to a cleaner summary format
        const summary = conversations.map(c => ({
            language: c.language,
            lastMessage: c.messages[c.messages.length - 1]?.content || 'Start chatting!',
            updatedAt: c.updatedAt
        }));

        res.json(summary);
    } catch (error) {
        console.error('Conversations List Error:', error);
        res.status(500).json({ error: 'Failed to fetch conversations' });
    }
};
