import { type Request, type Response } from 'express';
import openai from '../config/openai.js';
import User from '../models/User.js';
import AudioCache from '../models/AudioCache.js';
import { getLanguageConfig } from '../config/languages.js';
import { deductTokens, checkBalance } from '../services/tokenService.js';
import { AUDIO_RATES } from '../config/constants.js';

// GLOBAL STATE: Track the currently active ElevenLabs API Key index.
// This implements "Sticky/Stateful Locking" - we stay on a key until it fails (401/429).
let activeKeyIndex = 0;

// Helper: Sanitize Text for TTS to ensure only target language is spoken
function sanitizeForTTS(text: string, language: string): string {
    const config = getLanguageConfig(language);
    let cleaned = text;

    // 1. GLOBAL RULE: Remove content in parentheses or brackets (usually translations/explanations)
    cleaned = cleaned.replace(/\s*[\(\[].*?[\)\]]/g, '');

    // 2. Remove Hyphens (often used for syllabic breakdown in lessons, bad for TTS)
    cleaned = cleaned.replace(/-/g, ' ');

    // 3. TARGET SPECIFIC RULES (Driven by Universal Config)
    if (config.isNonLatin) {
        // Specific Arabic/Urdu 'al' normalization
        if (language === 'Arabic' || language === 'Urdu') {
            cleaned = cleaned.replace(/\bal\b/gi, 'ال');
        }

        // CRITICAL: Strip Latin Characters for Non-Latin Languages
        // Prevents "Lir" issue or reading English definitions
        const stripped = cleaned.replace(/[a-zA-Z]/g, '').trim();

        // FAILSAFE: If stripping characters results in ONLY punctuation/spaces
        const lettersOnly = stripped.replace(/[^\p{L}\p{N}]/gu, '');

        if (lettersOnly.length > 0) {
            cleaned = stripped;
        } else {
            console.log(`⚠️ Sanitization removed all content (Romanized Input detected). Reverting to: "${cleaned}"`);
            // Keep original mixed/romanized text if strip makes it empty
        }
    }

    return cleaned.trim();
}

export const generateSpeech = async (req: Request, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Generate Text-to-Speech'
       #swagger.description = 'Converts text to audio using ElevenLabs (Pro) or OpenAI (Standard).'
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
        // @ts-ignore
        const userId = req.auth.userId;

        if (!text) {
            res.status(400).json({ error: 'Text is required' });
            return;
        }

        const user = await User.findOne({ googleId: userId });
        console.log(`🎤 TTS Request: User=${userId} | Tier=${user?.tier} | Lang=${language} | Text="${text.substring(0, 15)}..."`);

        // --- 1. SANITIZATION ---
        const originalText = text;
        text = sanitizeForTTS(text, language);
        console.log(`🧹 Sanitization: "${originalText}" -> "${text}"`);

        if (!text || text.length === 0) {
            console.warn(`⚠️ Sanitization resulted in empty text. Lang: ${language} | Input: "${originalText}"`);
            res.status(400).json({ error: 'No valid target text found to speak.' });
            return;
        }

        // --- 2. CONFIGURATION ---
        const config = getLanguageConfig(language);

        // COST SAVING RULE:
        // Even if Tier 2 (Pro), if text is > 3 words, we downgrade to Standard (OpenAI/Browser) 
        // on long paragraphs.
        const isLongText = text.trim().split(/\s+/).length > 3;
        const isTier2 = user?.tier === 'Tier2';
        const isProPower = isTier2 && !isLongText;

        console.log(`👤 User Status: isProPower=${isProPower} (Tier=${user?.tier}, Long=${isLongText})`);

        // Get Logic from Config
        const voiceId = config.voiceId;
        const modelId = "eleven_turbo_v2_5";

        console.log(`⚙️ Config: Model=${modelId} | Voice ID=${voiceId} | Lang=${config.label}`);

        // --- 3. INTELLIGENT CACHE LOOKUP ---
        const cachedAudio = await AudioCache.findOne({ text, language, voice: voiceId });

        if (cachedAudio) {
            console.log(`🔊 Serving Cached (ElevenLabs) Audio for: "${text.substring(0, 20)}..." (Shared Cache)`);
            res.set('Content-Type', 'audio/mpeg');
            res.send(cachedAudio.audioData);
            return;
        }

        // ------------------------------------------------------------------
        // COST CALCULATION & DEDUCTION (If not cached)
        // ------------------------------------------------------------------
        const charCount = text.length;
        const thousands = Math.max(charCount / 1000, 0.001);

        let costPerThousand = 0;
        let markup = 2; // Default 2x

        // Determine Rate & Applicability
        let willGenerateParams = null; // { provider: 'ElevenLabs' | 'OpenAI', cost: number }

        if (isProPower) {
            // ElevenLabs
            costPerThousand = AUDIO_RATES.ElevenLabs;
            markup = 2;
            willGenerateParams = { provider: 'ElevenLabs' };
        } else if (config.ttsProvider === 'openai' || config.isNonLatin || (isTier2 && isLongText)) {
            // Standard via OpenAI Bridge
            // Tier 2 Long Text -> OpenAI (Better than browser, cheaper than 11Labs)
            costPerThousand = AUDIO_RATES.OpenAI;
            markup = user?.tier === 'Tier1' ? 2 : 3;
            willGenerateParams = { provider: 'OpenAI' };
        }

        // Only calculate deduction params upfront (Pre-flight check)
        let pendingDeduction = 0;
        let providerName = '';

        if (willGenerateParams) {
            const estimatedCost = (costPerThousand * thousands) * markup;
            pendingDeduction = Math.ceil(estimatedCost * 10000) / 10000;
            providerName = willGenerateParams.provider;

            if (pendingDeduction > 0 && (user?.tokens || 0) < pendingDeduction) {
                res.status(402).json({ error: 'Insufficient tokens for Audio', required: pendingDeduction });
                return;
            }
        }

        // --- 4. ACCESS CONTROL (After Cache Miss) ---
        if (!isProPower) {
            // SPECIAL HANDLING: Configured OpenAI Languages (Urdu, Arabic, or Manual Overrides like Italian)
            // Browser TTS is often terrible for these. We use OpenAI TTS (Cheaper than ElevenLabs) as a "Tier 1" bridge.
            // Tier 2 Long Text also falls here to avoid Browser TTS.
            if (config.ttsProvider === 'openai' || config.isNonLatin || (isTier2 && isLongText)) {
                console.log(`✨ Standard User (OpenAI Configured) - Switching to OpenAI TTS (Bridge)`);
                const openaiVoice = 'alloy'; // Standard neutral voice

                // 4a. Check OpenAI Cache
                const cachedOpenAI = await AudioCache.findOne({ text, language, voice: openaiVoice });
                if (cachedOpenAI) {
                    console.log(`🔊 Serving Cached (OpenAI) Audio`);
                    res.set('Content-Type', 'audio/mpeg');
                    res.send(cachedOpenAI.audioData);
                    return;
                }

                // 4b. Generate OpenAI
                try {
                    console.log(`🎙️ Generating OpenAI TTS | Voice: ${openaiVoice}`);
                    const mp3 = await openai.audio.speech.create({
                        model: "tts-1",
                        voice: openaiVoice,
                        input: text,
                    });

                    const buffer = Buffer.from(await mp3.arrayBuffer());

                    // Cache it
                    await AudioCache.create({ text, language, voice: openaiVoice, audioData: buffer });

                    // Deduct tokens ONLY after successful generation
                    if (pendingDeduction > 0) {
                        await deductTokens(userId, pendingDeduction, `tts_gen_${providerName}_${charCount}chars`);
                        console.log(`💰 Deducted ${pendingDeduction} tokens for ${charCount} chars TTS (${providerName}).`);
                    }

                    res.set('Content-Type', 'audio/mpeg');
                    res.send(buffer);
                    return;
                } catch (oaError) {
                    console.error("OpenAI TTS Failed, falling back to browser:", oaError);
                    // Fallthrough to 404
                }
            }

            console.log(`🚫 Standard User - Cache Miss - Falling back to Browser TTS`);
            res.status(404).json({ error: 'Audio not found in cache. Using browser fallback.' });
            return;
        }

        // --- 5. GENERATION (PRO ONLY WITH OPENAI FALLBACK) ---
        const keys = (process.env.ELEVENLABS_API_KEY || '').split(',').map(k => k.trim()).filter(k => k);

        let success = false;

        if (keys.length > 0) {
            let attempts = 0;
            while (attempts < keys.length) {
                const currentKey = keys[activeKeyIndex];
                if (!currentKey) { activeKeyIndex = 0; continue; }

                console.log(`💎 Generating (ElevenLabs) | Voice: ${voiceId} | KeyIndex: ${activeKeyIndex} | Attempt: ${attempts + 1}`);

                try {
                    const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'xi-api-key': currentKey },
                        body: JSON.stringify({
                            text: text,
                            model_id: modelId,
                            voice_settings: { stability: 0.5, similarity_boost: 0.75 }
                        })
                    });

                    if (response.status === 401 || response.status === 429) {
                        console.warn(`⚠️ ElevenLabs Key limited (${response.status}). Switching...`);
                        activeKeyIndex = (activeKeyIndex + 1) % keys.length;
                        attempts++;
                        continue;
                    }

                    if (!response.ok) {
                        const errDetails = await response.text();
                        console.error(`❌ ElevenLabs API Error (${response.status}):`, errDetails);
                        activeKeyIndex = (activeKeyIndex + 1) % keys.length;
                        attempts++;
                        continue;
                    }

                    const buff = Buffer.from(await response.arrayBuffer());
                    await AudioCache.create({ text, language, voice: voiceId, audioData: buff });

                    // Deduct tokens ONLY after successful generation
                    if (pendingDeduction > 0) {
                        await deductTokens(userId, pendingDeduction, `tts_gen_${providerName}_${charCount}chars`);
                        console.log(`💰 Deducted ${pendingDeduction} tokens for ${charCount} chars TTS (${providerName}).`);
                    }

                    res.set('Content-Type', 'audio/mpeg');
                    res.send(buff);
                    success = true;
                    break;
                } catch (fetchErr) {
                    console.error("ElevenLabs fetch attempt error:", fetchErr);
                    attempts++;
                }
            }
        }

        // --- FALLBACK TO OPENAI TTS IF ELEVENLABS FAILS OR HAS NO KEYS ---
        if (!success) {
            console.warn("⚠️ ElevenLabs unavailable/failed. Falling back to OpenAI TTS...");
            try {
                const openaiVoice = 'alloy';
                const mp3 = await openai.audio.speech.create({
                    model: "tts-1",
                    voice: openaiVoice,
                    input: text,
                });

                const buffer = Buffer.from(await mp3.arrayBuffer());
                await AudioCache.create({ text, language, voice: voiceId, audioData: buffer });

                if (pendingDeduction > 0) {
                    await deductTokens(userId, pendingDeduction, `tts_gen_OpenAI_fallback_${charCount}chars`);
                    console.log(`💰 Deducted ${pendingDeduction} tokens for ${charCount} chars TTS (OpenAI Fallback).`);
                }

                res.set('Content-Type', 'audio/mpeg');
                res.send(buffer);
                return;
            } catch (oaFallbackErr) {
                console.error("OpenAI Fallback TTS also failed:", oaFallbackErr);
                throw new Error("All TTS engines failed.");
            }
        }

    } catch (error) {
        console.error('TTS Error:', error);
        res.status(500).json({ error: 'Failed to generate speech' });
    }
};
