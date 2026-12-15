/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import type { Request, Response } from 'express';
import openai from '../config/openai.js';
import { AlphabetList } from '../models/AlphabetList.js';
import { AlphabetDetail } from '../models/AlphabetDetail.js';
import User from '../models/User.js';
import { PRICING_RATES } from '../config/constants.js';

export const getCharacterDetails = async (req: Request, res: Response): Promise<void> => {
    const { char, targetLanguage, nativeLanguage } = req.body;
    try {
        if (!char || !targetLanguage || !nativeLanguage) {
            res.status(400).json({ error: 'Missing required fields' });
            return;
        }

        // 1. Check Cache
        const cached = await AlphabetDetail.findOne({
            char,
            targetLang: targetLanguage,
            nativeLang: nativeLanguage
        });

        if (cached) {
            res.json(cached.data);
            return;
        }


        const systemPrompt = `
        You are an expert language tutor.
        Task: Explain the ${targetLanguage} letter/character "${char}" to a native "${nativeLanguage}" speaker.

        Output JSON format only:
        {
            "sound": "The STANDARD NAME or SOUND of the letter written IN ${targetLanguage} SCRIPT. (e.g. If Native is Bengali, write 'এ' or 'বি', NOT 'A' or 'B').",
            "pronunciationTip": "A precise tip on how to position mouth/tongue for the sound IN ${nativeLanguage} SCRIPT.",
            "exampleWord": "A very COMMON, BASIC word starting with ${char} (e.g. for 'ب' use 'باب' (Door))",
            "exampleMeaning": "Direct translation of the example word in ${nativeLanguage}",
            "romanization": "Standard latin romanization of the character"
        }`;

        // @ts-ignore
        const userId = req.auth?.userId;
        const user = await User.findOne({ googleId: userId });
        // @ts-ignore
        const userTier = (user?.tier as 'Tier1' | 'Tier2') || 'Free';
        const { model: aiModel } = PRICING_RATES[userTier] || PRICING_RATES['Free'];

        const completion = await openai.chat.completions.create({
            model: aiModel,
            messages: [
                { role: "system", content: systemPrompt },
                { role: "user", content: `Explain character: ${char}` }
            ],
            response_format: { type: "json_object" }
        });

        const responseText = completion.choices[0]?.message?.content || "{}";

        // Robust JSON Extraction (Grok might not follow strict JSON mode perfectly despite param)
        let data;
        try {
            // Clean markdown code blocks if present
            const cleanedText = responseText.replace(/```json/g, '').replace(/```/g, '').trim();
            data = JSON.parse(cleanedText);
        } catch (e) {
            const jsonMatch = responseText.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                data = JSON.parse(jsonMatch[0]);
            } else {
                throw new Error("Failed to parse JSON from Grok response");
            }
        }

        // 3. Save to Cache
        await AlphabetDetail.findOneAndUpdate(
            { char, targetLang: targetLanguage, nativeLang: nativeLanguage },
            { data },
            { upsert: true, new: true }
        );

        res.json(data);

    } catch (error) {
        console.error('Alphabet AI Error:', error);
        res.status(500).json({
            error: 'Failed to generate details',
            fallback: {
                sound: char,
                pronunciationTip: "Listen to the audio",
                exampleWord: "-",
                exampleMeaning: "-",
                romanization: "-"
            }
        });
    }
};

export const getAlphabetList = async (req: Request, res: Response): Promise<void> => {
    try {
        const { language, nativeLanguage } = req.body;
        if (!language || !nativeLanguage) {
            res.status(400).json({ error: 'Target language and Native language are required' });
            return;
        }

        // 1. Check Cache
        const cached = await AlphabetList.findOne({ language, nativeLang: nativeLanguage });
        if (cached) {
            res.json(cached.items);
            return;
        }

        // 2. Generate with Grok
        // Context for RAG-like accuracy
        const pinyinContext = `
        STANDARD CHINESE PINYIN REFERENCE:
        Initials:
        - b [char: 玻] (sound: bō), p [char: 坡] (sound: pō), m [char: 摸] (sound: mō), f [char: 佛] (sound: fō)
        - d [char: 得] (sound: dē), t [char: 特] (sound: tē), n [char: 讷] (sound: nē), l [char: 勒] (sound: lē)
        - g [char: 哥] (sound: gē), k [char: 科] (sound: kē), h [char: 喝] (sound: hē)
        - j [char: 基] (sound: jī), q [char: 欺] (sound: qī), x [char: 希] (sound: xī)
        - zh [char: 知] (sound: zhī), ch [char: 吃] (sound: chī), sh [char: 诗] (sound: shī), r [char: 日] (sound: rī)
        - z [char: 资] (sound: zī), c [char: 雌] (sound: cī), s [char: 思] (sound: sī)
        - y [char: 衣] (sound: yī), w [char: 屋] (sound: wū)
        
        Finals:
        - a [char: 啊] (sound: a), o [char: 喔] (sound: o), e [char: 鹅] (sound: e)
        - i [char: 衣] (sound: yi), u [char: 乌] (sound: wu), ü [char: 迂] (sound: yu)
        - ai [char: 哀] (sound: ai), ei [char: 诶] (sound: ei), ui [char: 威] (sound: wei)
        - ao [char: 熬] (sound: ao), ou [char: 欧] (sound: ou), iu [char: 优] (sound: you)
        - ie [char: 耶] (sound: ye), üe [char: 约] (sound: yue), er [char: 儿] (sound: er)
        - an [char: 安] (sound: an), en [char: 恩] (sound: en), in [char: 因] (sound: yin)
        - un [char: 温] (sound: wen), ün [char: 晕] (sound: yun)
        - ang [char: 昂] (sound: ang), eng [char: 亨] (sound: eng), ing [char: 英] (sound: ying), ong [char: 轰] (sound: hong)
        `;

        const prompt = `
        Task: List the STANDARD MODERN alphabet/script characters for the language "${language}".
        Target Audience: Native speakers of "${nativeLanguage}".
        
        CONTEXT_DOC:
        ${language.toLowerCase().includes('chinese') ? pinyinContext : "N/A"}

        Requirements:
        - Return a STRICT JSON array of objects.
        - Fields: "char", "type" (vowel/consonant), "sound".
        - IMPORTANT: "sound" must be the **PRONUNCIATION/NAME in ${nativeLanguage}**.
          - **CRITICAL**: If ${nativeLanguage} uses a Non-Latin script (e.g. Bengali, Arabic, Hindi), **WRITE THE SOUND IN THAT NATIVE ${nativeLanguage} SCRIPT**.
          - Do NOT use English/Latin Romanization for these languages.
          - Example (Target: English, Native: Bengali):
            - Char: 'A' -> Sound: 'এ' (NOT 'EI')
            - Char: 'B' -> Sound: 'বি' (NOT 'BI')
            - Char: 'C' -> Sound: 'সি' (NOT 'SI')
          - Example (Target: English, Native: Spanish):
            - Char: 'A' -> Sound: 'Ei'
        
        RULES:
          - EXCLUDE archaic/obsolete characters.
          - EXCLUDE diacritics/modifiers as standalone characters.
          - EXCLUDE complex conjuncts.
          - STRICTLY MODERN: Only include characters used in current, standard primary education textbooks.
          - For Bengali: Standard 11 Vowels (অ to ঔ) and Standard Consonants. Do NOT include ঌ or ৡ.
          - For Chinese: 
            - USE THE PROVIDED CONTEXT_DOC.
            - **CRITICAL**: The "char" MUST be the Chinese Character from the Context (e.g. '玻', '坡'). Do NOT use 'b', 'p' (Roman/English/Pinyin) as the char.
            - The "sound" MUST be the Pinyin from the Context (e.g. 'bō', 'pō').

        Example Output: [{ "char": "ا", "type": "consonant", "sound": "Alif" }]
        `;

        // @ts-ignore
        const userId = req.auth?.userId;
        const user = await User.findOne({ googleId: userId });
        // @ts-ignore
        const userTier = (user?.tier as 'Tier1' | 'Tier2') || 'Free';
        const { model: aiModel } = PRICING_RATES[userTier] || PRICING_RATES['Free'];

        const completion = await openai.chat.completions.create({
            model: aiModel,
            messages: [
                { role: "system", content: "You are a helpful API that returns strictly valid JSON arrays." },
                { role: "user", content: prompt }
            ]
        });

        const responseText = completion.choices[0]?.message?.content || "[]";
        console.log(`[Grok Alphabet] Raw response for ${language} -> ${nativeLanguage}:`, responseText.substring(0, 100) + "...");

        // Robust JSON Extraction
        const jsonMatch = responseText.match(/\[[\s\S]*\]/);
        if (!jsonMatch) {
            throw new Error("No JSON array found in AI response");
        }

        const data = JSON.parse(jsonMatch[0]);

        if (!Array.isArray(data)) {
            throw new Error("AI response is not an array");
        }

        // 3. Save to Cache
        await AlphabetList.findOneAndUpdate(
            { language, nativeLang: nativeLanguage },
            { items: data },
            { upsert: true, new: true }
        );

        res.json(data);
    } catch (error) {
        console.error('Alphabet List AI Error:', error);
        res.status(500).json({ error: 'Failed to fetch alphabet list' });
    }
}

export const completeCharacter = async (req: Request, res: Response): Promise<void> => {
    try {
        const { char, language } = req.body;
        // @ts-ignore
        const userId = req.auth.userId;

        if (!char || !language) {
            res.status(400).json({ error: 'Missing required fields' });
            return;
        }

        // Use findOneAndUpdate for atomic update
        // 1. Ensure languageProgress exists for this language
        // 2. Add char to masteredCharacters if not present (addToSet)
        // 3. Increment XP slightly (e.g. 5 XP per char mastery)

        // Note: Map keys in Mongoose are string literals, so we access via dot notation for updates if keys are standard,
        // BUT for dynamic Map keys like "Spanish", "French", we need constructed paths.
        // Mongoose Maps are tricky with dot notation. Using $set on the path `languageProgress.Spanish.masteredCharacters` works.

        const user = await import('../models/User.js').then(m => m.default.findOne({ googleId: userId }));
        if (!user) {
            res.status(404).json({ error: 'User not found' });
            return;
        }

        // Initialize progress for this language if missing
        if (!user.languageProgress.get(language)) {
            user.languageProgress.set(language, {
                xp: 0, level: 1, streak: 0, currentUnit: 0, currentLesson: 0, masteredCharacters: []
            } as any);
        }

        const progress = user.languageProgress.get(language) as any;

        // Init array if undefined (backward compatibility)
        if (!progress.masteredCharacters) progress.masteredCharacters = [];

        // Add if new
        if (!progress.masteredCharacters.includes(char)) {
            progress.masteredCharacters.push(char);
            progress.xp += 5; // Bonus XP

            // Recalculate global XP
            user.lessonsCompleted += 1; // Count as a micro-lesson? Maybe not. Let's just track XP.

            // Mark modified because we mutated the Map value directly
            user.markModified('languageProgress');
            await user.save();

            res.json({ success: true, xp: 5, status: 'mastered' });
        } else {
            res.json({ success: true, xp: 0, status: 'already_mastered' });
        }

    } catch (error) {
        console.error('Complete Character Error:', error);
        res.status(500).json({ error: 'Failed to save progress' });
    }
};
