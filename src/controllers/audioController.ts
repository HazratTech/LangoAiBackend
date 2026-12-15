/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response } from 'express';
import { getLanguageConfig } from '../config/languages.js';
import { synthesizeNativeSpeech } from '../services/ttsService.js';

// Helper: Sanitize Text for TTS to ensure only target language phonemes are spoken
function sanitizeForTTS(text: string, language: string): string {
    const config = getLanguageConfig(language);
    let cleaned = text;

    // 1. Remove content in parentheses or brackets (usually romanization or translations)
    cleaned = cleaned.replace(/\s*[\(\[].*?[\)\]]/g, '');

    // 2. Remove Hyphens (often used for syllabic breakdown in lessons, disrupts natural prosody)
    cleaned = cleaned.replace(/-/g, ' ');

    // 3. Target Specific Rules
    if (config.isNonLatin) {
        if (language === 'Arabic' || language === 'Urdu') {
            cleaned = cleaned.replace(/\bal\b/gi, 'ال');
        }

        // Strip stray Latin characters for non-Latin languages
        const stripped = cleaned.replace(/[a-zA-Z]/g, '').trim();
        const lettersOnly = stripped.replace(/[^\p{L}\p{N}]/gu, '');

        if (lettersOnly.length > 0) {
            cleaned = stripped;
        }
    }

    return cleaned.trim();
}

export const generateSpeech = async (req: Request, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Generate Studio-Quality Native Text-to-Speech'
       #swagger.description = 'Synthesizes native studio pronunciation optimized for Asian, Middle Eastern, and Western languages.'
       #swagger.requestBody = {
           required: true,
           content: {
               "application/json": {
                   schema: { $ref: "#/components/schemas/GenerateSpeechRequest" }
               }
           }
       }
       #swagger.responses[200] = {
           description: "Audio Stream (MPEG)",
           content: {
               "audio/mpeg": {
                   schema: { type: "string", format: "binary" }
               }
           }
       }
    */
    try {
        let { text, language } = req.body;

        if (!text || typeof text !== 'string') {
            res.status(400).json({ error: 'Text is required' });
            return;
        }

        const originalText = text;
        text = sanitizeForTTS(text, language || 'English');

        if (!text || text.length === 0) {
            text = originalText.trim();
        }

        console.log(`🎤 TTS Request: Lang=${language} | Cleaned="${text.substring(0, 25)}"`);

        // Use native multi-engine synthesis with intelligent caching:
        // - Microsoft Edge Neural for Asian / Middle East languages (Urdu, Bengali, Arabic, Hindi, etc.)
        // - ElevenLabs Multilingual v2 for Western European languages
        // - OpenAI TTS-1-HD fallback
        const result = await synthesizeNativeSpeech(text, language || 'English');

        res.set({
            'Content-Type': 'audio/mpeg',
            'Content-Length': result.buffer.length.toString(),
            'X-TTS-Provider': result.provider,
            'Cache-Control': 'public, max-age=31536000, immutable'
        });

        res.send(result.buffer);
    } catch (error: any) {
        console.error('❌ TTS Generation Error:', error?.message || error);
        res.status(500).json({ error: 'Failed to generate speech' });
    }
};
