/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose, { type Document, Schema } from 'mongoose';

export interface IVocabulary extends Document {
    word: string;
    translation: string;
    language: string; // Target Language
    nativeLanguage: string; // Translation Language (Added)
    exampleSentence: string;
    difficulty: 'beginner' | 'intermediate' | 'advanced';
}

const VocabularySchema = new Schema<IVocabulary>({
    word: { type: String, required: true },
    translation: { type: String, required: true },
    language: { type: String, required: true },
    nativeLanguage: { type: String, required: true, default: 'English' }, // Added with default
    exampleSentence: { type: String },
    difficulty: { type: String, enum: ['beginner', 'intermediate', 'advanced'], default: 'beginner' },
});

// Prevent Duplicates per language pair
VocabularySchema.index({ word: 1, language: 1, nativeLanguage: 1 }, { unique: true });

const Vocabulary = mongoose.model<IVocabulary>('Vocabulary', VocabularySchema);

export default Vocabulary;
