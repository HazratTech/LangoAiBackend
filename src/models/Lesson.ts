/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose, { type Document, Schema } from 'mongoose';
import { type IVocabulary } from './Vocabulary.js';

export interface ILesson extends Document {
    title: string;
    topic: string;
    type: 'lesson' | 'quiz' | 'exam';
    difficulty: string;
    content: string; // Markdown content (Legacy/Summary)
    modules: {
        type: 'concept' | 'vocabulary' | 'dialogue' | 'exercise' | 'recognition_exercise' | 'structure_focus' | 'sentence_builder' | 'fill_in_blank' | 'error_detection' | 'mini_comprehension';
        data: any;
    }[];
    vocabulary: IVocabulary[]; // Embedded for simplicity
    questions?: {
        question: string;
        options: string[];
        correctAnswer: string;
        explanation?: string;
    }[];
    language: string;       // target language
    nativeLanguage: string; // user's native language
    isCompleted: boolean;   // completion status
    createdAt: Date;
    userId: string;
}

const LessonSchema: Schema = new Schema({
    title: { type: String, required: true },
    topic: { type: String, required: true },
    type: {
        type: String,
        enum: ['lesson', 'quiz', 'exam'],
        default: 'lesson'
    },
    difficulty: {
        type: String,
        enum: ['beginner', 'intermediate', 'advanced'],
        default: 'beginner'
    },
    // structured modules
    modules: [
        {
            type: { type: String, enum: ['concept', 'vocabulary', 'dialogue', 'exercise', 'recognition_exercise', 'structure_focus', 'sentence_builder', 'fill_in_blank', 'error_detection', 'mini_comprehension'] }, // Added 'vocabulary'
            data: { type: Schema.Types.Mixed } // Flexible payload for each type
        }
    ],

    // Fallbacks (Legacy support or flat access)
    content: { type: String, default: '' },
    vocabulary: [
        {
            word: String,
            translation: String,
            exampleSentence: String,
            difficulty: String
        }
    ],
    // Deprecated in favor of modules, but kept for exams
    questions: [
        {
            question: String,
            options: [String],
            correctAnswer: String,
            explanation: String
        }
    ],
    isCompleted: {
        type: Boolean,
        default: false
    },
    language: { type: String, default: 'Spanish' },
    nativeLanguage: { type: String, default: 'English' },
    userId: { type: String, required: true, index: true }
}, { timestamps: true });

const Lesson = mongoose.model<ILesson>('Lesson', LessonSchema);

export default Lesson;
