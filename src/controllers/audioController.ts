import { type Request, type Response } from 'express';
import openai from '../config/openai.js';

import User from '../models/User.js';
import AudioCache from '../models/AudioCache.js';

// GLOBAL STATE: Track the currently active ElevenLabs API Key index.
// This implements "Sticky/Stateful Locking" - we stay on a key until it fails (401/429).
let activeKeyIndex = 0;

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
        const stripped = cleaned.replace(/[a-zA-Z]/g, '').trim();

        // FAILSAFE: If stripping characters results in ONLY punctuation/spaces (e.g. input was "Salaam!" -> "!"),
        // we MUST revert to the original text. Better to read standard Romanized text than nothing/symbols.
        // Check if it's just symbols.
        // [a-zA-Z] are gone. If we have nothing but symbols, revert.
        // Let's rely on length check of "stripped" excluding symbols.
        const lettersOnly = stripped.replace(/[^\p{L}\p{N}]/gu, '');

        if (lettersOnly.length > 0) {
            cleaned = stripped;
        } else {
            console.log(`⚠️ Sanitization removed all content (Romanized Input detected). Reverting to: "${cleaned}"`);
            // Keep original mixed/romanized text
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

        // ACCESS CONTROL NOTE: We do NOT block Free users here anymore.
        // We want them to check the Shared Cache first.
        // If cache misses, THEN we block them from generating new audio (Step 4).
        const user = await User.findOne({ googleId: userId });
        console.log(`🎤 TTS Request: User=${userId} | Tier=${user?.tier} | Lang=${language} | Text="${text.substring(0, 15)}..."`);

        // --- 1. SANITIZATION (Applied to ALL Languages) ---
        // Ensures only the target language text is sent to the engine
        const originalText = text;
        text = sanitizeForTTS(text, language);

        console.log(`🧹 Sanitization: "${originalText}" -> "${text}"`);

        // If sanitization resulted in empty string (e.g. user selected only English text), fallback/error
        if (!text || text.length === 0) {
            // Fallback: If we stripped everything, maybe just read original?
            // User requested STRICT target language. Reading nothing is better than reading English.
            // But let's return a silent success or error?
            // Let's return error so frontend knows.
            // OR send a space so it plays silence.
            console.warn(`⚠️ Sanitization resulted in empty text. Lang: ${language} | Input: "${originalText}"`);
            res.status(400).json({ error: 'No valid target text found to speak.' });
            return;
        }

        // --- 2. ACCESS CONTROL & VOICE CONFIGURATION ---
        // PRICING TIER MAPPING:
        // Tier1 = "Standard Plan" (Basic AI)
        // Tier2 = "Pro Power Plan" (ElevenLabs + More Gems)
        // LOGIC: Only Tier 2 gets ElevenLabs.
        const isProPower = user?.tier === 'Tier2';
        console.log(`👤 User Status: isProPower=${isProPower}`);

        const ELEVENLABS_VOICES = {
            AUTHORITATIVE: "mRdG9GYEjJmIzqbYTidv", // Sana
            CLEAR: "21m00Tcm4TlvDq8ikWAM",        // Rachel
            SOFT: "EXAVITQu4vr4xnSDxMaL",           // Bella
            INDIAN: "2F1KINpxsttim2WfMbVs",         // Fallback Indian
            // Custom Voices
            HINDI: "FmBhnvP58BK0vz65OOj7",    // Viraj
            BENGALI: "WiaIVvI1gDL4vT4y7qUU",  // Suman
            URDU: "9cI5mhBtM4WtQ9Fo6jWQ",    // SARA
            TAMIL: "xPVEa1fRos3Rlvw7i1XC",    // Ashwin
            JAPANESE: "GKDaBI8TKSBJVhsCLD6n", // Aiko
            CHINESE: "gU2KtIu9OZWy3KqiqNj6",  // Lee Ting Ting
            TURKISH: "dgeCtiGkvIwzoR09qzjl",  // Murat
            ARABIC: "LXrTqFIgiubkrMkwvOUr",   // Masry
            INDONESIAN: "i8CJLmX03JoyL7Dl2LaT", // Firman
            RUSSIAN: "dHAwRJVaEPhU907QLTPW",  // Natalia
            GERMAN: "lx8LAX2EUAKftVz0Dk5z",   // Juan
            KOREAN: "bciERhbhQhAIWwvnQA7H"    // Seongmin Yoo
        };

        // ElevenLabs Setup
        let voiceId = ELEVENLABS_VOICES.CLEAR; // Default generic
        // Switching to Turbo v2.5 for broader language support (32 languages) including Tamil, Chinese, Turkish
        let modelId = "eleven_turbo_v2_5";

        switch (language) {
            case 'Arabic':
                voiceId = ELEVENLABS_VOICES.ARABIC;
                break;
            case 'Turkish':
                voiceId = ELEVENLABS_VOICES.TURKISH;
                break;
            case 'Hindi':
                voiceId = ELEVENLABS_VOICES.HINDI;
                break;
            case 'Bengali':
                voiceId = ELEVENLABS_VOICES.BENGALI;
                break;
            case 'Tamil':
                voiceId = ELEVENLABS_VOICES.TAMIL;
                break;
            case 'Japanese':
                voiceId = ELEVENLABS_VOICES.JAPANESE;
                break;
            case 'Chinese':
                voiceId = ELEVENLABS_VOICES.CHINESE;
                break;
            case 'Indonesian':
                voiceId = ELEVENLABS_VOICES.INDONESIAN;
                break;
            case 'Russian':
                voiceId = ELEVENLABS_VOICES.RUSSIAN;
                break;
            case 'German':
                voiceId = ELEVENLABS_VOICES.GERMAN;
                break;
            case 'Korean':
                voiceId = ELEVENLABS_VOICES.KOREAN;
                break;

            // Group mappings
            case 'Urdu': // Urdu -> Hindi/Indian style (Viraj might work well for Urdu too, but let's stick to Authoritative or Indian fallback)
                voiceId = ELEVENLABS_VOICES.URDU;
                break;
            case 'Telugu':
            case 'Kannada':
            case 'Malayalam':
            case 'Marathi':
            case 'Gujarati':
            case 'Punjabi':
                voiceId = ELEVENLABS_VOICES.INDIAN;
                break;

            case 'Spanish':
            case 'Portuguese':
            case 'French':
            case 'Italian':
                voiceId = ELEVENLABS_VOICES.SOFT;
                break;

            case 'Farsi':
                voiceId = ELEVENLABS_VOICES.AUTHORITATIVE;
                break;

            default:
                voiceId = ELEVENLABS_VOICES.CLEAR;
                break;
        }

        console.log(`⚙️ Config: Model=${modelId} | Voice=${Object.keys(ELEVENLABS_VOICES).find(key => ELEVENLABS_VOICES[key as keyof typeof ELEVENLABS_VOICES] === voiceId)}`);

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
            console.log(`🚫 Standard User - Cache Miss - Falling back to Browser TTS`);
            res.status(404).json({ error: 'Audio not found in cache. Using browser fallback.' });
            return;
        }

        // --- 5. GENERATION (PRO ONLY) ---
        // "only elevellabs tts should be cached not others" -> We are generating ElevenLabs here.

        const keys = (process.env.ELEVENLABS_API_KEY || '').split(',').map(k => k.trim()).filter(k => k);
        if (keys.length === 0) throw new Error("ELEVENLABS_API_KEY_MISSING");

        let attempts = 0;
        let success = false;

        // Loop through keys if we hit quotas
        while (attempts < keys.length) {
            const currentKey = keys[activeKeyIndex];

            // Safety check for index bounds (in case list changed)
            if (!currentKey) {
                activeKeyIndex = 0;
                continue;
            }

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

            // FAILOVER LOGIC: 401 (Unauthorized/Quota) or 429 (Rate Limit)
            if (response.status === 401 || response.status === 429) {
                console.warn(`⚠️ ElevenLabs Key at index ${activeKeyIndex} exhausted/limited (Status ${response.status}). Switching to next key...`);

                // Switch to next key and LOCK it
                activeKeyIndex = (activeKeyIndex + 1) % keys.length;
                attempts++;
                continue; // Retry immediately with new key
            }

            if (!response.ok) {
                // Other errors (500, 400 bad request) -> Do NOT rotate keys, just fail.
                throw new Error(`ElevenLabs Error: ${response.statusText}`);
            }

            // SUCCESS
            const buff = Buffer.from(await response.arrayBuffer());
            await AudioCache.create({ text, language, voice: voiceId, audioData: buff }); // Cache it

            res.set('Content-Type', 'audio/mpeg');
            res.send(buff);
            success = true;
            break; // Done
        }

        if (!success) {
            throw new Error("All ElevenLabs keys exhausted or failed.");
        }

    } catch (error) {
        console.error('TTS Error:', error);
        res.status(500).json({ error: 'Failed to generate speech' });
    }
};
