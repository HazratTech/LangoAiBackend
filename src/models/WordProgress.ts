/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose, { type Document, Schema } from 'mongoose';

export interface IWordProgress extends Document {
    userId: mongoose.Types.ObjectId;
    vocabularyId: mongoose.Types.ObjectId; // Link to the global definition
    word: string; // Denormalized for easier querying
    language: string;

    // SRS Metrics (SuperMemo-2 style)
    nextReviewDate: Date;
    interval: number; // Days
    easeFactor: number;
    streak: number;

    lastReviewed: Date;
}

const WordProgressSchema = new Schema<IWordProgress>({
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    vocabularyId: { type: Schema.Types.ObjectId, ref: 'Vocabulary', required: true },
    word: { type: String, required: true },
    language: { type: String, required: true },

    nextReviewDate: { type: Date, default: Date.now },
    interval: { type: Number, default: 0 }, // 0 = New
    easeFactor: { type: Number, default: 2.5 },
    streak: { type: Number, default: 0 },

    lastReviewed: { type: Date, default: null }
});

// Index for fast "Due Reviews" lookup
WordProgressSchema.index({ userId: 1, language: 1, nextReviewDate: 1 });
// Ensure one progress entry per word per user
WordProgressSchema.index({ userId: 1, vocabularyId: 1 }, { unique: true });

const WordProgress = mongoose.model<IWordProgress>('WordProgress', WordProgressSchema);

export default WordProgress;
