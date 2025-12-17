import { type Request, type Response } from 'express';
import openai from '../config/openai.js';

import User from '../models/User.js';
import AudioCache from '../models/AudioCache.js';

// Helper: Sanitize Text for TTS to ensure only target language is spoken
function sanitizeForTTS(text: string, language: string): string {
    // List of languages that DO NOT use Latin script
    // For these, we strip all English/Latin characters to prevent transliteration reading
    const NON_LATIN_LANGS = [
        'Arabic', 'Urdu', 'Bengali', 'Hindi', 'Farsi', 'Russian', 'Japanese', 'Korean', 'Chinese', 'Thai', 'Greek',
        'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Marathi', 'Gujarati', 'Punjabi'
    ];

    let cleaned = text;

    // 1. GLOBAL RULE: Remove content in parentheses or brackets (usually translations/explanations)
    // e.g. "Hola (Hello)" -> "Hola"
    // e.g. "Bonjour [Formal]" -> "Bonjour"
    cleaned = cleaned.replace(/\s*[\(\[].*?[\)\]]/g, '');

    // 2. Remove Hyphens (often used for syllabic breakdown in lessons, bad for TTS)
    // e.g. "al-akh-dar" -> "al akh dar" (or removed entirely if non-latin)
    cleaned = cleaned.replace(/-/g, ' ');

    // 3. TARGET SPECIFIC RULES
    if (NON_LATIN_LANGS.includes(language)) {
        // Specific Arabic/Urdu 'al' normalization
        if (language === 'Arabic' || language === 'Urdu') {
            cleaned = cleaned.replace(/\bal\b/gi, 'ال');
        }

        // CRITICAL: Strip Latin Characters for Non-Latin Languages
        // Prevents "Lir" issue or reading English definitions
        cleaned = cleaned.replace(/[a-zA-Z]/g, '').trim();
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

        // ACCESS CONTROL: Check if user is Premium
        const user = await User.findOne({ googleId: userId });
        if (!user || user.tier === 'Free') {
            res.status(403).json({ error: 'Premium Feature', message: 'High-fidelity TTS is available for Tier 1+ users only.' });
            return;
        }

        // --- 1. SANITIZATION (Applied to ALL Languages) ---
        // Ensures only the target language text is sent to the engine
        text = sanitizeForTTS(text, language);

        // If sanitization resulted in empty string (e.g. user selected only English text), fallback/error
        if (!text || text.length === 0) {
            // Fallback: If we stripped everything, maybe just read original?
            // User requested STRICT target language. Reading nothing is better than reading English.
            // But let's return a silent success or error?
            // Let's return error so frontend knows.
            // OR send a space so it plays silence.
            console.warn(`⚠️ Sanitization resulted in empty text for lang: ${language}`);
            res.status(400).json({ error: 'No valid target text found to speak.' });
            return;
        }

        // --- 2. ACCESS CONTROL & VOICE CONFIGURATION ---
        const isProPower = user.tier === 'Tier2' || user.tier === 'Tier3';

        const ELEVENLABS_VOICES = {
            AUTHORITATIVE: "ErXwobaYiN019PkySvjV", // Antoni
            CLEAR: "21m00Tcm4TlvDq8ikWAM",        // Rachel
            ENERGETIC: "AZnzlk1XvdvUeBnXmlld",    // Domi
            SOFT: "EXAVITQu4vr4xnSDxMaL",           // Bella
            INDIAN: "2F1KINpxsttim2WfMbVs"          // authentic Indian
        };

        // ElevenLabs Setup
        let voiceId = ELEVENLABS_VOICES.CLEAR; // Default generic
        let modelId = "eleven_multilingual_v2";

        switch (language) {
            case 'Arabic':
            case 'Urdu':
            case 'German':
            case 'Russian':
            case 'Farsi':
            case 'Turkish':
                voiceId = ELEVENLABS_VOICES.AUTHORITATIVE;
                break;
            case 'Hindi':
            case 'Bengali':
            case 'Tamil':
            case 'Telugu':
            case 'Kannada':
            case 'Malayalam':
            case 'Marathi':
            case 'Gujarati':
            case 'Punjabi':
                voiceId = ELEVENLABS_VOICES.INDIAN;
                break;
            case 'Japanese':
            case 'Spanish':
                voiceId = ELEVENLABS_VOICES.ENERGETIC;
                break;
            case 'French':
            case 'Italian':
                voiceId = ELEVENLABS_VOICES.SOFT;
                break;
            default:
                voiceId = ELEVENLABS_VOICES.CLEAR;
                break;
        }

        // --- 3. INTELLIGENT CACHE LOOKUP (ElevenLabs Only) ---
        // "if other click on same word and if he is not in pro plan then it should look database"

        // Exact Match Attempt
        const cachedAudio = await AudioCache.findOne({ text, language, voice: voiceId });

        if (cachedAudio) {
            console.log(`🔊 Serving Cached (ElevenLabs) Audio for: "${text.substring(0, 20)}..." (Shared Cache)`);
            res.set('Content-Type', 'audio/mpeg');
            res.send(cachedAudio.audioData);
            return;
        }

        // --- 4. GENERATION ACCESS CONTROL ---

        if (!isProPower) {
            // "if not then use the free service" implies Browser TTS (Client Side)
            // If we are here, Cache missed.
            // Standard User cannot generate ElevenLabs.
            // Return 404 or specific status so Client knows to use window.speechSynthesis
            console.log(`� Standard User - Cache Miss - Falling back to Browser TTS`);
            res.status(404).json({ error: 'Audio not found in cache. Using browser fallback.' });
            return;
        }

        // --- 5. GENERATION (PRO ONLY) ---
        // "only elevellabs tts should be cached not others" -> We are generating ElevenLabs here.

        const ELEVEN_KEY = process.env.ELEVENLABS_API_KEY;
        if (!ELEVEN_KEY) throw new Error("ELEVENLABS_API_KEY_MISSING");

        console.log(`💎 Generating (ElevenLabs) for: "${text.substring(0, 15)}..." | Voice: ${voiceId}`);
        const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'xi-api-key': ELEVEN_KEY },
            body: JSON.stringify({
                text: text,
                model_id: modelId,
                voice_settings: { stability: 0.5, similarity_boost: 0.75 }
            })
        });

        if (!response.ok) throw new Error(`ElevenLabs Error: ${response.statusText}`);
        const buff = Buffer.from(await response.arrayBuffer());

        await AudioCache.create({ text, language, voice: voiceId, audioData: buff }); // Cache it
        res.set('Content-Type', 'audio/mpeg');
        res.send(buff);

    } catch (error) {
        console.error('TTS Error:', error);
        res.status(500).json({ error: 'Failed to generate speech' });
    }
};
