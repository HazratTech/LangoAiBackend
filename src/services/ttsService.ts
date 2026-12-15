/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts';
import openai from '../config/openai.js';
import AudioCache from '../models/AudioCache.js';
import { getLanguageConfig } from '../config/languages.js';

export interface VoiceMapping {
    edgeVoice: string;
    elevenLangCode?: string;
    openaiVoice: 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer';
    isAsianOrMiddleEast?: boolean;
}

export const VOICE_REGISTRY: Record<string, VoiceMapping> = {
    Urdu: {
        edgeVoice: 'ur-PK-UzmaNeural',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Bengali: {
        edgeVoice: 'bn-BD-NabanitaNeural',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Arabic: {
        edgeVoice: 'ar-SA-ZariyahNeural',
        elevenLangCode: 'ar',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Hindi: {
        edgeVoice: 'hi-IN-SwaraNeural',
        elevenLangCode: 'hi',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Japanese: {
        edgeVoice: 'ja-JP-NanamiNeural',
        elevenLangCode: 'ja',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Chinese: {
        edgeVoice: 'zh-CN-XiaoxiaoNeural',
        elevenLangCode: 'zh',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Korean: {
        edgeVoice: 'ko-KR-SunHiNeural',
        elevenLangCode: 'ko',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Tamil: {
        edgeVoice: 'ta-IN-PallaviNeural',
        elevenLangCode: 'ta',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Telugu: {
        edgeVoice: 'te-IN-ShrutiNeural',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Turkish: {
        edgeVoice: 'tr-TR-EmelNeural',
        elevenLangCode: 'tr',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Russian: {
        edgeVoice: 'ru-RU-SvetlanaNeural',
        elevenLangCode: 'ru',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Farsi: {
        edgeVoice: 'fa-IR-DilaraNeural',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Thai: {
        edgeVoice: 'th-TH-PremwadeeNeural',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Indonesian: {
        edgeVoice: 'id-ID-GadisNeural',
        elevenLangCode: 'id',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: true
    },
    Spanish: {
        edgeVoice: 'es-ES-ElviraNeural',
        elevenLangCode: 'es',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: false
    },
    French: {
        edgeVoice: 'fr-FR-DeniseNeural',
        elevenLangCode: 'fr',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: false
    },
    German: {
        edgeVoice: 'de-DE-KatjaNeural',
        elevenLangCode: 'de',
        openaiVoice: 'onyx',
        isAsianOrMiddleEast: false
    },
    Italian: {
        edgeVoice: 'it-IT-ElsaNeural',
        elevenLangCode: 'it',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: false
    },
    Portuguese: {
        edgeVoice: 'pt-BR-FranciscaNeural',
        elevenLangCode: 'pt',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: false
    },
    Romanian: {
        edgeVoice: 'ro-RO-AlinaNeural',
        elevenLangCode: 'ro',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: false
    },
    English: {
        edgeVoice: 'en-US-JennyNeural',
        elevenLangCode: 'en',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: false
    }
};

/**
 * 1. Microsoft Edge Neural Speech Synthesis
 * Best-in-class native pronunciation for Urdu, Bengali, Arabic, Hindi, and Asian languages.
 */
export async function synthesizeWithEdge(text: string, voiceName: string): Promise<Buffer> {
    return new Promise(async (resolve, reject) => {
        try {
            const tts = new MsEdgeTTS();
            await tts.setMetadata(voiceName, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
            const { audioStream } = tts.toStream(text);

            const chunks: Buffer[] = [];
            audioStream.on('data', (chunk: Buffer) => chunks.push(chunk));
            audioStream.on('end', () => {
                try { tts.close(); } catch { }
                const finalBuffer = Buffer.concat(chunks);
                if (finalBuffer.length > 0) {
                    resolve(finalBuffer);
                } else {
                    reject(new Error('Edge TTS returned empty audio buffer'));
                }
            });
            audioStream.on('error', (err: any) => {
                try { tts.close(); } catch { }
                reject(err);
            });
        } catch (err) {
            reject(err);
        }
    });
}

/**
 * 2. ElevenLabs Multilingual v2 Speech Synthesis
 * Best for emotional resonance in supported Western languages, Japanese, Chinese, and Arabic.
 */
export async function synthesizeWithElevenLabs(
    text: string,
    voiceId: string,
    langCode?: string
): Promise<Buffer> {
    const keys = (process.env.ELEVENLABS_API_KEY || '')
        .split(',')
        .map(k => k.trim())
        .filter(Boolean);

    if (keys.length === 0) {
        throw new Error('No ElevenLabs API keys configured');
    }

    const payload: Record<string, any> = {
        text: text,
        model_id: 'eleven_multilingual_v2', // Upgraded from English-only turbo model
        voice_settings: {
            stability: 0.5,
            similarity_boost: 0.75
        }
    };

    if (langCode) {
        payload.language_code = langCode;
    }

    let lastError: any = null;

    for (const key of keys) {
        try {
            const response = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'xi-api-key': key
                },
                body: JSON.stringify(payload)
            });

            if (response.status === 401 || response.status === 429) {
                lastError = new Error(`ElevenLabs key rate-limited or invalid (${response.status})`);
                continue;
            }

            if (!response.ok) {
                const errText = await response.text();
                lastError = new Error(`ElevenLabs error: ${errText}`);
                continue;
            }

            const arrayBuf = await response.arrayBuffer();
            return Buffer.from(arrayBuf);
        } catch (e) {
            lastError = e;
        }
    }

    throw lastError || new Error('All ElevenLabs keys failed');
}

/**
 * 3. OpenAI TTS-1-HD Synthesis
 * Reliable fallback with high-definition audio and language-appropriate persona voices.
 */
export async function synthesizeWithOpenAI(
    text: string,
    voice: 'alloy' | 'echo' | 'fable' | 'onyx' | 'nova' | 'shimmer' = 'nova'
): Promise<Buffer> {
    const mp3 = await openai.audio.speech.create({
        model: 'tts-1-hd', // High definition model for crisp phoneme separation
        voice: voice,
        input: text
    });

    return Buffer.from(await mp3.arrayBuffer());
}

/**
 * Master Speech Synthesizer:
 * Routes to the optimal provider based on target language phonology,
 * caching results in MongoDB AudioCache.
 */
export async function synthesizeNativeSpeech(
    text: string,
    language: string
): Promise<{ buffer: Buffer; provider: string; voice: string }> {
    const config = getLanguageConfig(language);
    const mapping = VOICE_REGISTRY[language] || {
        edgeVoice: 'en-US-JennyNeural',
        openaiVoice: 'nova',
        isAsianOrMiddleEast: false
    };

    const isAsianOrMiddleEast = mapping.isAsianOrMiddleEast || config.isNonLatin;

    // --- STEP 1: Check MongoDB AudioCache ---
    const cached = await AudioCache.findOne({ text, language });
    if (cached && cached.audioData) {
        return {
            buffer: cached.audioData,
            provider: 'AudioCache',
            voice: cached.voice || mapping.edgeVoice
        };
    }

    let audioBuffer: Buffer | null = null;
    let successfulProvider = '';
    let usedVoice = '';

    // --- STEP 2: Provider Cascade ---
    // For Asian & Middle Eastern languages (Urdu, Bengali, Arabic, Hindi, Japanese, Chinese, etc.):
    // Microsoft Edge Neural produces the most authentic native dialect pronunciation.
    if (isAsianOrMiddleEast) {
        // Attempt 1: Microsoft Neural Engine
        try {
            audioBuffer = await synthesizeWithEdge(text, mapping.edgeVoice);
            successfulProvider = 'Microsoft-Neural';
            usedVoice = mapping.edgeVoice;
        } catch (edgeErr) {
            console.warn(`[TTS] Edge Neural failed for ${language}, falling to ElevenLabs/OpenAI:`, edgeErr);
        }

        // Attempt 2: ElevenLabs Multilingual (if language code supported)
        if (!audioBuffer && mapping.elevenLangCode && config.voiceId) {
            try {
                audioBuffer = await synthesizeWithElevenLabs(text, config.voiceId, mapping.elevenLangCode);
                successfulProvider = 'ElevenLabs-Multilingual';
                usedVoice = config.voiceId;
            } catch (elevenErr) {
                console.warn(`[TTS] ElevenLabs failed for ${language}:`, elevenErr);
            }
        }

        // Attempt 3: OpenAI TTS-1-HD
        if (!audioBuffer) {
            try {
                audioBuffer = await synthesizeWithOpenAI(text, mapping.openaiVoice);
                successfulProvider = 'OpenAI-HD';
                usedVoice = mapping.openaiVoice;
            } catch (openAiErr) {
                console.error(`[TTS] OpenAI fallback failed for ${language}:`, openAiErr);
            }
        }
    } else {
        // For Western European languages (Spanish, French, German, Italian, English):
        // Attempt 1: ElevenLabs Multilingual
        if (config.voiceId) {
            try {
                audioBuffer = await synthesizeWithElevenLabs(text, config.voiceId, mapping.elevenLangCode);
                successfulProvider = 'ElevenLabs-Multilingual';
                usedVoice = config.voiceId;
            } catch (elevenErr) {
                console.warn(`[TTS] ElevenLabs Western failed for ${language}:`, elevenErr);
            }
        }

        // Attempt 2: Microsoft Neural Engine
        if (!audioBuffer) {
            try {
                audioBuffer = await synthesizeWithEdge(text, mapping.edgeVoice);
                successfulProvider = 'Microsoft-Neural';
                usedVoice = mapping.edgeVoice;
            } catch (edgeErr) {
                console.warn(`[TTS] Edge Neural Western failed for ${language}:`, edgeErr);
            }
        }

        // Attempt 3: OpenAI TTS-1-HD
        if (!audioBuffer) {
            try {
                audioBuffer = await synthesizeWithOpenAI(text, mapping.openaiVoice);
                successfulProvider = 'OpenAI-HD';
                usedVoice = mapping.openaiVoice;
            } catch (openAiErr) {
                console.error(`[TTS] OpenAI Western fallback failed for ${language}:`, openAiErr);
            }
        }
    }

    if (!audioBuffer || audioBuffer.length === 0) {
        throw new Error(`All neural TTS engines failed for language: ${language}`);
    }

    // --- STEP 3: Store in MongoDB AudioCache ---
    try {
        await AudioCache.create({
            text,
            language,
            voice: usedVoice,
            audioData: audioBuffer
        });
        console.log(`[TTS] Cached speech audio for "${text.substring(0, 20)}..." (${language} via ${successfulProvider})`);
    } catch (cacheErr) {
        console.warn('[TTS] Failed to cache audio document:', cacheErr);
    }

    return {
        buffer: audioBuffer,
        provider: successfulProvider,
        voice: usedVoice
    };
}
