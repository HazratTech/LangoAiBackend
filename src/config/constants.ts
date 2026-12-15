/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

export const PRICING_RATES = {
    Free: {
        model: 'gpt-4o',
        inputRate: 0.15,
        outputRate: 0.60
    },
    Tier1: {
        model: 'gpt-4o',
        inputRate: 0.40,
        outputRate: 1.20
    },
    Tier2: {
        model: 'gpt-4o',
        inputRate: 0.35,
        outputRate: 1.00
    }
};


export const CHAT_HISTORY_LIMITS = {
    'Free': 4,
    'Tier1': 8,
    'Tier2': 16
};

// Costs per 1,000 characters
export const AUDIO_RATES = {
    OpenAI: 0.015,     // ~$0.015 per 1k chars (Standard)
    ElevenLabs: 0.18   // ~$0.18 per 1k chars (Premium)
};
