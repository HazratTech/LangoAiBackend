/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose, { Schema, Document } from 'mongoose';

export interface ITokenLog extends Document {
    userId: mongoose.Types.ObjectId;
    action: string; // e.g., 'chat_message', 'lesson_generation', 'daily_claim', 'purchase'
    amount: number; // positive for earn, negative for spend
    description?: string; // Optional detail
    timestamp: Date;
}

const TokenLogSchema = new Schema<ITokenLog>({
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    action: { type: String, required: true },
    amount: { type: Number, required: true },
    description: { type: String },
    timestamp: { type: Date, default: Date.now, index: true }
});

const TokenLog = mongoose.model<ITokenLog>('TokenLog', TokenLogSchema);
export default TokenLog;
