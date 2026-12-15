/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

export interface LanguageConfig {
    code: string;
    label: string;
    flag: string;
    direction: 'ltr' | 'rtl';
    hasSpaces: boolean;
    voiceId: string;
    isNonLatin: boolean;
    locale: string;
    scriptPrompt?: string;
    scriptRegex?: RegExp;
    ttsProvider: 'browser' | 'openai'; // Configurable TTS Source
}

// Voice ID Constants (ElevenLabs Native & High-Quality Voices)
const VOICES = {
    AUTHORITATIVE: "mRdG9GYEjJmIzqbYTidv", // Sana
    CLEAR: "21m00Tcm4TlvDq8ikWAM",         // Rachel
    SOFT: "EXAVITQu4vr4xnSDxMaL",          // Bella
    INDIAN: "2F1KINpxsttim2WfMbVs",        // Fallback Indian

    // Custom Native Voices
    HINDI: "FmBhnvP58BK0vz65OOj7",     // Viraj
    BENGALI: "WiaIVvI1gDL4vT4y7qUU",   // Suman
    URDU: "9cI5mhBtM4WtQ9Fo6jWQ",      // SARA
    TAMIL: "xPVEa1fRos3Rlvw7i1XC",     // Ashwin
    JAPANESE: "GKDaBI8TKSBJVhsCLD6n",  // Aiko
    CHINESE: "gU2KtIu9OZWy3KqiqNj6",   // Lee Ting Ting
    TURKISH: "dgeCtiGkvIwzoR09qzjl",   // Murat
    ARABIC: "LXrTqFIgiubkrMkwvOUr",    // Masry
    INDONESIAN: "i8CJLmX03JoyL7Dl2LaT",// Firman
    RUSSIAN: "dHAwRJVaEPhU907QLTPW",   // Natalia
    GERMAN: "lx8LAX2EUAKftVz0Dk5z",    // Juan
    KOREAN: "bciERhbhQhAIWwvnQA7H",    // Seongmin Yoo
    ROMANIAN: "GRHbHyXbUO8nF4YexVTa"   // Anca
};

export const LANGUAGES: LanguageConfig[] = [
    {
        code: 'English',
        label: 'English',
        flag: '/flags/us.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.CLEAR,
        isNonLatin: false,
        locale: 'en-US',
        ttsProvider: 'browser'
    },
    {
        code: 'Spanish',
        label: 'Spanish',
        flag: '/flags/es.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.SOFT,
        isNonLatin: false,
        locale: 'es-ES',
        ttsProvider: 'browser'
    },
    {
        code: 'French',
        label: 'French',
        flag: '/flags/fr.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.SOFT,
        isNonLatin: false,
        locale: 'fr-FR',
        ttsProvider: 'browser'
    },
    {
        code: 'German',
        label: 'German',
        flag: '/flags/de.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.GERMAN,
        isNonLatin: false,
        locale: 'de-DE',
        ttsProvider: 'browser'
    },
    {
        code: 'Italian',
        label: 'Italian',
        flag: '/flags/it.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.SOFT,
        isNonLatin: false,
        locale: 'it-IT',
        ttsProvider: 'openai'
    },
    {
        code: 'Portuguese',
        label: 'Portuguese',
        flag: '/flags/pt.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.SOFT,
        isNonLatin: false,
        locale: 'pt-BR',
        ttsProvider: 'browser'
    },
    {
        code: 'Russian',
        label: 'Russian',
        flag: '/flags/ru.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.RUSSIAN,
        isNonLatin: true,
        locale: 'ru-RU',
        scriptPrompt: 'Привет как дела',
        scriptRegex: /[\u0400-\u04FF]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Japanese',
        label: 'Japanese',
        flag: '/flags/jp.svg',
        direction: 'ltr',
        hasSpaces: false,
        voiceId: VOICES.JAPANESE,
        isNonLatin: true,
        locale: 'ja-JP',
        scriptPrompt: 'こんにちは',
        scriptRegex: /[\u3040-\u309F\u30A0-\u30FF\u4E00-\u9FAF]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Chinese',
        label: 'Chinese',
        flag: '/flags/cn.svg',
        direction: 'ltr',
        hasSpaces: false,
        voiceId: VOICES.CHINESE,
        isNonLatin: true,
        locale: 'zh-CN',
        scriptPrompt: '你好',
        scriptRegex: /[\u4E00-\u9FAF]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Korean',
        label: 'Korean',
        flag: '/flags/kr.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.KOREAN,
        isNonLatin: true,
        locale: 'ko-KR',
        scriptPrompt: '안녕하세요',
        scriptRegex: /[\uAC00-\uD7AF\u1100-\u11FF]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Hindi',
        label: 'Hindi',
        flag: '/flags/in.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.HINDI,
        isNonLatin: true,
        locale: 'hi-IN',
        scriptPrompt: 'नमस्ते',
        scriptRegex: /[\u0900-\u097F]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Bengali',
        label: 'Bengali',
        flag: '/flags/bd.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.BENGALI,
        isNonLatin: true,
        locale: 'bn-BD',
        scriptPrompt: 'হ্যালো',
        scriptRegex: /[\u0980-\u09FF]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Urdu',
        label: 'Urdu',
        flag: '/flags/pk.svg',
        direction: 'rtl',
        hasSpaces: true,
        voiceId: VOICES.URDU,
        isNonLatin: true,
        locale: 'ur-PK',
        scriptPrompt: 'سلام',
        scriptRegex: /[\u0600-\u06FF]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Arabic',
        label: 'Arabic',
        flag: '/flags/sa.svg',
        direction: 'rtl',
        hasSpaces: true,
        voiceId: VOICES.ARABIC,
        isNonLatin: true,
        locale: 'ar-SA',
        scriptPrompt: 'مرحبا كيف حالك',
        scriptRegex: /[\u0600-\u06FF]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Farsi',
        label: 'Farsi',
        flag: '/flags/ir.svg',
        direction: 'rtl',
        hasSpaces: true,
        voiceId: VOICES.AUTHORITATIVE,
        isNonLatin: true,
        locale: 'fa-IR',
        scriptPrompt: 'سلام',
        scriptRegex: /[\u0600-\u06FF]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Turkish',
        label: 'Turkish',
        flag: '/flags/tr.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.TURKISH,
        isNonLatin: false,
        locale: 'tr-TR',
        ttsProvider: 'browser'
    },
    {
        code: 'Tamil',
        label: 'Tamil',
        flag: '/flags/in.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.TAMIL,
        isNonLatin: true,
        locale: 'ta-IN',
        scriptRegex: /[\u0B80-\u0BFF]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Telugu',
        label: 'Telugu',
        flag: '/flags/in.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.INDIAN,
        isNonLatin: true,
        locale: 'te-IN',
        scriptRegex: /[\u0C00-\u0C7F]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Indonesian',
        label: 'Indonesian',
        flag: '/flags/id.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.INDONESIAN,
        isNonLatin: false,
        locale: 'id-ID',
        ttsProvider: 'browser'
    },
    {
        code: 'Thai',
        label: 'Thai',
        flag: '/flags/th.svg',
        direction: 'ltr',
        hasSpaces: false,
        voiceId: VOICES.CLEAR,
        isNonLatin: true,
        locale: 'th-TH',
        scriptPrompt: 'สวัสดี',
        scriptRegex: /[\u0E00-\u0E7F]/u,
        ttsProvider: 'openai'
    },
    {
        code: 'Romanian',
        label: 'Romanian',
        flag: '/flags/ro.svg',
        direction: 'ltr',
        hasSpaces: true,
        voiceId: VOICES.ROMANIAN,
        isNonLatin: false,
        locale: 'ro-RO',
        ttsProvider: 'browser'
    }
];

export const getLanguageConfig = (code: string): LanguageConfig => {
    return LANGUAGES.find(l => l.code === code) || LANGUAGES[0] as LanguageConfig;
};
