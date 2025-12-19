import { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import openai from '../config/openai.js';
import User from '../models/User.js';
import { getOrSyncUser } from '../utils/userSync.js';

interface MulterRequest extends Request {
    file?: Express.Multer.File;
}

export const transcribeAudio = async (req: Request, res: Response): Promise<void> => {
    let filePath = '';
    const start = Date.now();
    try {
        const multerReq = req as MulterRequest;
        // @ts-ignore
        const userId = req.auth.userId;

        // 1. STRICT TIER GATE (Tier 2 Only)
        // We check this BEFORE processing the file to save resources.
        // Use consistent lookup helper
        const user = await getOrSyncUser(userId);

        if (!user) {
            console.log(`❌ Voice: User object null after sync for ID ${userId}`);
            res.status(401).json({ error: 'User not found' });
            if (multerReq.file) fs.unlinkSync(multerReq.file.path);
            return;
        }

        // Robust check: Normalize to lowercase, remove spaces
        // 1. STRICT TIER GATE (Any Paid Tier)
        // Schema enforces Enum ['Free', 'Tier1', 'Tier2']. We block ONLY 'Free'.
        if (user.tier === 'Free' && user.role !== 'admin') {
            console.log(`🔒 Access Denied for ${user.email} (Tier: ${user.tier})`);

            // Explicitly returning 403 to trigger the Toast in frontend
            res.status(403).json({
                error: 'Premium Feature',
                message: 'Voice input is available on Pro Plans.',
                debug: `User Tier: ${user.tier}`,
                code: 'UPGRADE_REQUIRED'
            });
            if (multerReq.file) fs.unlinkSync(multerReq.file.path);
            return;
        }

        if (!multerReq.file) {
            res.status(400).json({ error: 'No audio file provided' });
            return;
        }

        // Multer saves with no extension. OpenAI needs extension to infer type.
        // Rename file to include .webm
        const originalPath = multerReq.file.path;
        const newPath = originalPath + '.webm';
        fs.renameSync(originalPath, newPath);
        filePath = newPath;

        console.log(`🎤 Whisper: Transcribing for ${user.email} (${(multerReq.file.size / 1024).toFixed(1)} KB) -> ${filePath}...`);

        // 2. Transcribe with OpenAI Whisper
        // whisper-1 is the model. It's cheap and highly accurate.

        // Prepare strict parameters to avoid TS exactOptionalPropertyTypes error
        // Language Mapping for OpenAI (ISO-639-1) -> Full Name
        const LANGUAGE_MAP: Record<string, { code: string; name: string }> = {
            'English': { code: 'en', name: 'English' },
            'Spanish': { code: 'es', name: 'Spanish' },
            'French': { code: 'fr', name: 'French' },
            'German': { code: 'de', name: 'German' },
            'Italian': { code: 'it', name: 'Italian' },
            'Portuguese': { code: 'pt', name: 'Portuguese' },
            'Russian': { code: 'ru', name: 'Russian' },
            'Japanese': { code: 'ja', name: 'Japanese' },
            'Chinese': { code: 'zh', name: 'Chinese' },
            'Korean': { code: 'ko', name: 'Korean' },
            'Arabic': { code: 'ar', name: 'Arabic' },
            'Hindi': { code: 'hi', name: 'Hindi' },
            'Turkish': { code: 'tr', name: 'Turkish' },
            'Urdu': { code: 'ur', name: 'Urdu' },
            'Bengali': { code: 'bn', name: 'Bengali' },
            'Dutch': { code: 'nl', name: 'Dutch' },
            'Polish': { code: 'pl', name: 'Polish' },
            'Indonesian': { code: 'id', name: 'Indonesian' }
        };

        // Helper: Title Case Normalization (e.g. "spanish" -> "Spanish")
        const toTitleCase = (str: string | undefined | null) => str ? str.charAt(0).toUpperCase() + str.slice(1).toLowerCase().trim() : '';

        // PRIORITY: Check Request Body first (Active Chat), then fallback to User Profile
        const activeLangRaw = req.body?.language;
        const targetLangReq = toTitleCase(activeLangRaw) || user.targetLanguage || 'English';
        const nativeLangReq = user.nativeLanguage || 'English';

        const targetInfo = LANGUAGE_MAP[targetLangReq] || { code: 'en', name: 'English' };
        const nativeInfo = LANGUAGE_MAP[nativeLangReq] || { code: 'en', name: 'English' };

        // Script-Based Prompts to FORCE the correct alphabet (avoid Romanization)
        // e.g. "Ma ismuka" -> "ما اسمك"
        const SCRIPT_PROMPTS: Record<string, string> = {
            'Arabic': 'مرحبا كيف حالك', // Arabic Script
            'Russian': 'Привет как дела', // Cyrillic
            'Japanese': 'こんにちは', // Kanji/Hiragana
            'Chinese': '你好', // Hanzi
            'Korean': '안녕하세요', // Hangul
            'Hindi': 'नमस्ते', // Devanagari
            'Urdu': 'سلام', // Arabic Script
            'Bengali': 'হ্যালো', // Bengali Script
            'Greek': 'Γεια', // Greek Script
            'Thai': 'สวัสดี', // Thai Script
        };

        const scriptPrompt = SCRIPT_PROMPTS[targetInfo.name] || "";

        // Prepare strict parameters to avoid TS exactOptionalPropertyTypes error
        const params: any = {
            file: fs.createReadStream(filePath),
            model: "whisper-1",
            prompt: scriptPrompt,
            temperature: 0,
            language: targetInfo.code,
            response_format: "verbose_json" // Request detailed segments/scores
        };

        // Explicit cast to any because the SDK return type depends on response_format string
        const transcription: any = await openai.audio.transcriptions.create(params);

        const text = transcription.text.trim();
        const segments = transcription.segments || [];

        // 3. SCIENTIFIC SILENCE DETECTION (No Speech Probability)
        // Switch to MINIMUM probability.
        // If the "Most Speech-Like" segment is still confident silence (> 0.6), then it's all silence.
        // This protects short speech (low prob) surrounded by silence (high prob) from being averaged out.
        let minNoSpeechProb = 1.0;
        if (segments.length > 0) {
            minNoSpeechProb = Math.min(...segments.map((s: any) => s.no_speech_prob || 1.0));
        }

        console.log(`🔍 Whisper Analysis: "${text.substring(0, 30)}..." | MinProbSilence: ${minNoSpeechProb.toFixed(2)} | Duration: ${transcription.duration}s`);

        // Threshold: 0.6 (60% sure it's silence)
        // If even the best segment is > 60% silence, reject it.
        if (minNoSpeechProb > 0.6) {
            console.log(`🔇 Rejected due to High Silence Probability (Min: ${minNoSpeechProb.toFixed(2)})`);
            if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
            res.status(400).json({ error: 'No speech detected', code: 'SILENCE' });
            return;
        }

        // 4. Hallucination / Text Filter (Backup Layer)
        const HALLUCINATIONS = [
            "If you have any questions, please post them in the comments.",
            "If you have any questions, please leave them in the comments.",
            "Thanks for watching!",
            "Thank you for watching!",
            "Please subscribe",
            "Amara.org",
            "Subtitles by",
            "if you have any questions",
            "【音声なし】",
            "【無音】",
            "(Silence)",
            "[Silence]",
            "[BLANK_AUDIO]"
        ];

        const activeText = text.toLowerCase().trim();
        const isHallucination = HALLUCINATIONS.some(h => activeText.includes(h.toLowerCase()));
        const isBracketed = /^[\(\[\【].*[\)\]\】]$/.test(text.trim());

        if (!text || text.length < 2 || isHallucination || isBracketed) {
            console.log(`⚠️ Whisper Hallucination/Silence Detected (Text Filter): "${text}"`);
            if (filePath && fs.existsSync(filePath)) fs.unlinkSync(filePath);
            res.status(400).json({ error: 'No speech detected', code: 'SILENCE' });
            return;
        }

        console.log(`✅ Whisper: Transcription complete in ${Date.now() - start}ms: "${text.substring(0, 30)}..."`);

        // 3. Cleanup Temp File
        fs.unlinkSync(filePath);

        // 4. Return Text
        res.json({ text: transcription.text });

    } catch (error) {
        console.error('Voice Transcription Error:', error);
        // Cleanup on error
        if (filePath && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
        res.status(500).json({ error: 'Failed to transcribe audio' });
    }
};
