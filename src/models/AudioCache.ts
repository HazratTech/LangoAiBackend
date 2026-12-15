/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose, { Schema, type Document } from 'mongoose';

export interface IAudioCache extends Document {
    text: string;
    language: string;
    voice: string;
    speed?: number;
    audioData: Buffer;
    createdAt: Date;
}

const AudioCacheSchema = new Schema<IAudioCache>(
    {
        text: { type: String, required: true },
        language: { type: String, required: true },
        voice: { type: String, required: true },
        speed: { type: Number, default: 1.0 },
        audioData: { type: Buffer, required: true }, // Binary MP3 data
        createdAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 } // Auto-delete after 30 days (Optional, to save DB space if unused)
    },
    {
        timestamps: true
    }
);

// Compound Index for fast lookups
AudioCacheSchema.index({ text: 1, language: 1, voice: 1, speed: 1 });

const AudioCache = mongoose.model<IAudioCache>('AudioCache', AudioCacheSchema);

export default AudioCache;
