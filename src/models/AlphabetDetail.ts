/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose from 'mongoose';

const AlphabetDetailSchema = new mongoose.Schema({
    char: { type: String, required: true },
    targetLang: { type: String, required: true },
    nativeLang: { type: String, required: true },
    data: {
        sound: String,
        pronunciationTip: String,
        exampleWord: String,
        exampleMeaning: String,
        romanization: String
    },
    createdAt: { type: Date, default: Date.now }
});

// Compound index for fast lookups
AlphabetDetailSchema.index({ char: 1, targetLang: 1, nativeLang: 1 }, { unique: true });

export const AlphabetDetail = mongoose.model('AlphabetDetail', AlphabetDetailSchema);
