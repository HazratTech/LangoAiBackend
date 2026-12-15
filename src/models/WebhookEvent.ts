/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose, { Schema, Document } from 'mongoose';

export interface IWebhookEvent extends Document {
    eventId: string; // The Razorpay Event ID (x-razorpay-event-id)
    eventType: string;
    processedAt: Date;
}

const WebhookEventSchema = new Schema<IWebhookEvent>(
    {
        eventId: { type: String, required: true, unique: true },
        eventType: { type: String, required: true },
        processedAt: { type: Date, default: Date.now, expires: 60 * 60 * 24 * 7 } // Auto-delete after 7 days
    }
);

const WebhookEvent = mongoose.model<IWebhookEvent>('WebhookEvent', WebhookEventSchema);

export default WebhookEvent;
