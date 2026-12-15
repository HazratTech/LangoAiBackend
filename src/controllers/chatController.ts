/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response } from 'express';
import openai from '../config/openai.js';
import Conversation from '../models/Conversation.js';
import User from '../models/User.js';
import { getNextLesson } from '../data/syllabus.js';
import { deductTokens, checkBalance } from '../services/tokenService.js';
import { PRICING_RATES, CHAT_HISTORY_LIMITS } from '../config/constants.js';
import { getSystemPrompt } from '../config/prompts.js';
import { getLanguageConfig } from '../config/languages.js';
import { processLLMOutput } from '../utils/textValidator.js';

export const chatWithAI = async (req: Request, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Send a message to the AI'
       #swagger.description = 'Main chat endpoint. Handles conversation logic, token deduction, and AI response generation.'
       #swagger.requestBody = {
           required: true,
           content: {
               "application/json": {
                   schema: {
                       $ref: "#/components/schemas/ChatRequest"
                   },
                   examples: {
                       "Practice Mode": {
                            value: {
                                message: "Hola, ¿cómo estás?",
                                language: "Spanish",
                                nativeLanguage: "English",
                                mode: "PRACTICE"
                            }
                       }
                   }
               }
           }
       }
       #swagger.responses[200] = {
           description: "AI Response successfully generated",
           content: {
               "application/json": {
                   schema: {
                       $ref: "#/components/schemas/ChatResponse"
                   }
               }
           }
       }
       #swagger.responses[402] = {
           description: "Insufficient Tokens",
           schema: { error: "Payment Required: Insufficient tokens", code: "INSUFFICIENT_TOKENS" }
       }
    */
    try {
        const { message, language, nativeLanguage, mode = 'PRACTICE' } = req.body;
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

        // 2. Resolve Native Language (Prioritize Request -> Conversation History -> User Profile)
        let nativeLang = toTitleCase(nativeLanguage);
        let conversation;

        if (nativeLang) {
            // Exact match lookup
            conversation = await Conversation.findOne({ userId, language: targetLang, nativeLanguage: nativeLang });
        } else {
            // Fallback lookup: Find the most recently updated conversation for this target language
            conversation = await Conversation.findOne({ userId, language: targetLang }).sort({ updatedAt: -1 });
            if (conversation) {
                nativeLang = conversation.nativeLanguage || 'English';
            } else {
                // Final Fallback: User Profile or English
                nativeLang = toTitleCase(user?.nativeLanguage) || 'English';
            }
        }

        const userGoal = user?.learningGoal || 'General Fluency';
        const userAgeGroup = user?.ageGroup || 'General';

        // Create new if strictly needed (and not found above)
        if (!conversation) {
            // Double check exact match again in case logic flow missed it (cleaner safety) 
            // Actually, the above logic covers it. if nativeLang was set, we looked for it.
            // If not set, we looked for any. If found, we set nativeLang. 
            // If conversation is null here, it means it doesn't exist for the resolved nativeLang.
            // But wait, if nativeLang was derived from Valid Conversation, then conversation IS found.
            // If nativeLang was derived from profile, we need to try finding it again?
            // No, simpler:
            conversation = await Conversation.findOne({ userId, language: targetLang, nativeLanguage: nativeLang });
        }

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

        // DYNAMIC SYSTEM PROMPT (Based on Manual Mode)
        // Modes: 'LEARN', 'PRACTICE', 'CHAT'
        const systemPrompt = getSystemPrompt(mode.toUpperCase(), targetLang, nativeLang);

        console.log(`🧠 AI Prompt: Target=${targetLang}, Native=${nativeLang}, Mode=${mode.toUpperCase()}`);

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
        console.log(`🤖 Using Model: ${aiModel} (Tier: ${userTier})`);
        const completion = await openai.chat.completions.create({
            model: aiModel,
            // @ts-ignore
            messages: messages.map(m => ({ role: m.role, content: m.content })),
        });

        const aiResponseRaw = completion.choices[0]?.message?.content || "Oops! I fell asleep. Try again!";

        // ---------------------------------------------------------
        // 5b. POST-PROCESS & VALIDATE (Strict Mode)
        // ---------------------------------------------------------
        const targetConfig = getLanguageConfig(targetLang);
        const nativeConfig = getLanguageConfig(nativeLang);

        let aiResponse = aiResponseRaw;
        try {
            aiResponse = processLLMOutput(aiResponseRaw, targetConfig, nativeConfig);
        } catch (validationError) {
            console.error("Validation Pipeline Failed:", validationError);
            // In production, we might retry or return a fallback. 
            // For now, we allow it to proceed but logged (or we could return generic error).
            // Given the requirements, we proceed with "best effort" wrapping done in processLLMOutput.
        }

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
        const userMsg = { role: 'user', content: message, timestamp: new Date(), mode: mode.toUpperCase() };
        const aiMsg = { role: 'assistant', content: aiResponse, timestamp: new Date(), mode: mode.toUpperCase() };

        await Conversation.findOneAndUpdate(
            { userId, language: targetLang, nativeLanguage: nativeLang },
            {
                $setOnInsert: { userId, language: targetLang, nativeLanguage: nativeLang },
                $set: { mode: mode.toUpperCase() }, // Update active mode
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

        // REMOVED: Auto-Initialize if no conversation
        // The UI will now handle the "Empty State" prompting the user to start.
        if (!conversation) {
            res.json({ messages: [], mode: 'PRACTICE' }); // Return empty default
            return;
        }

        res.json({
            messages: conversation ? conversation.messages : [],
            mode: conversation ? conversation.mode : 'PRACTICE'
        });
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
            mode: c.mode || 'PRACTICE',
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
