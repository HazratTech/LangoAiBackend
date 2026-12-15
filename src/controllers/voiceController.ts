/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import openai from '../config/openai.js';
import User from '../models/User.js';
import { getOrSyncUser } from '../utils/userSync.js';
import { getLanguageConfig } from '../config/languages.js';

interface MulterRequest extends Request {
    file?: Express.Multer.File;
}

export const transcribeAudio = async (req: Request, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Transcribe Audio (Whisper)'
       #swagger.description = 'Upload an audio file (webm/mp3) to transcribe it to text.'
       #swagger.consumes = ['multipart/form-data']
       #swagger.parameters['file'] = {
           in: 'formData',
           type: 'file',
           required: true,
           description: 'Audio file to transcribe'
       }
       #swagger.parameters['language'] = {
           in: 'formData',
           type: 'string',
           description: 'Target language hint (optional)'
       }
       #swagger.responses[200] = {
           description: "Transcription successful",
           schema: { text: "Hola, ¿cómo estás?" }
       }
    */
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

        // Helper: Title Case Normalization (e.g. "spanish" -> "Spanish")
        const toTitleCase = (str: string | undefined | null) => str ? str.charAt(0).toUpperCase() + str.slice(1).toLowerCase().trim() : '';

        // PRIORITY: Check Request Body first (Active Chat), then fallback to User Profile
        const activeLangRaw = req.body?.language;
        const targetLangReq = toTitleCase(activeLangRaw) || user.targetLanguage || 'English';

        // Use Universal Config
        const targetConfig = getLanguageConfig(targetLangReq);
        const whisperLanguageCode = targetConfig.locale.split('-')[0]; // 'en-US' -> 'en'

        const scriptPrompt = targetConfig.scriptPrompt || "";

        // Prepare strict parameters to avoid TS exactOptionalPropertyTypes error
        const params: any = {
            file: fs.createReadStream(filePath),
            model: "whisper-1",
            prompt: scriptPrompt,
            temperature: 0,
            language: whisperLanguageCode,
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
