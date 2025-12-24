import { type Request, type Response } from 'express';
import openai from '../config/openai.js';
import User from '../models/User.js';
import AudioCache from '../models/AudioCache.js';
import { getLanguageConfig } from '../config/languages.js';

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
        // Tier2 = "Pro Power Plan" (ElevenLabs)
        const isProPower = user?.tier === 'Tier2';
        console.log(`👤 User Status: isProPower=${isProPower}`);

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

        // --- 4. ACCESS CONTROL (After Cache Miss) ---
        if (!isProPower) {
            console.log(`🚫 Standard User - Cache Miss - Falling back to Browser TTS`);
            res.status(404).json({ error: 'Audio not found in cache. Using browser fallback.' });
            return;
        }

        // --- 5. GENERATION (PRO ONLY) ---
        const keys = (process.env.ELEVENLABS_API_KEY || '').split(',').map(k => k.trim()).filter(k => k);
        if (keys.length === 0) throw new Error("ELEVENLABS_API_KEY_MISSING");

        let attempts = 0;
        let success = false;

        while (attempts < keys.length) {
            const currentKey = keys[activeKeyIndex];
            if (!currentKey) { activeKeyIndex = 0; continue; }

            console.log(`💎 Generating (ElevenLabs) | Voice: ${voiceId} | KeyIndex: ${activeKeyIndex} | Attempt: ${attempts + 1}`);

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

            if (!response.ok) throw new Error(`ElevenLabs Error: ${response.statusText}`);

            const buff = Buffer.from(await response.arrayBuffer());
            await AudioCache.create({ text, language, voice: voiceId, audioData: buff });

            res.set('Content-Type', 'audio/mpeg');
            res.send(buff);
            success = true;
            break;
        }

        if (!success) throw new Error("All ElevenLabs keys exhausted.");

    } catch (error) {
        console.error('TTS Error:', error);
        res.status(500).json({ error: 'Failed to generate speech' });
    }
};
