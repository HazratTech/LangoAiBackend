/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose, { type Document, Schema } from 'mongoose';

interface IMessage {
    role: 'user' | 'assistant';
    content: string;
    timestamp: Date;
    mode?: 'LEARN' | 'PRACTICE' | 'CHAT'; // Per-message mode
}

export interface IConversation extends Document {
    userId: string;
    language: string;
    nativeLanguage?: string; // New field
    mode?: 'LEARN' | 'PRACTICE' | 'CHAT'; // Last active mode (fallback)
    messages: IMessage[];
    createdAt: Date;
    updatedAt: Date;
}

const ConversationSchema = new Schema<IConversation>(
    {
        userId: { type: String, required: true },
        language: { type: String, required: true, default: 'Spanish' },
        nativeLanguage: { type: String, default: 'English' }, // Default for migration
        mode: { type: String, enum: ['LEARN', 'PRACTICE', 'CHAT'], default: 'PRACTICE' },
        messages: [
            {
                role: { type: String, enum: ['user', 'assistant'], required: true },
                content: { type: String, required: true },
                timestamp: { type: Date, default: Date.now },
                mode: { type: String, enum: ['LEARN', 'PRACTICE', 'CHAT'] } // Optional, defaults to conversation mode if missing
            },
        ],
    },
    {
        timestamps: true,
    }
);

// Compound unique index to prevent duplicate chats for the same language pair
ConversationSchema.index({ userId: 1, language: 1, nativeLanguage: 1 }, { unique: true });

const Conversation = mongoose.model<IConversation>('Conversation', ConversationSchema);

export default Conversation;
