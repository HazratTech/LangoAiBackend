/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose, { Schema, Document } from 'mongoose';

export interface ITransaction extends Document {
    userId: mongoose.Types.ObjectId;
    razorpayPaymentId: string;
    razorpayOrderId?: string;
    razorpaySubscriptionId?: string;
    paypalSubscriptionId?: string;
    amount: number; // in smallest currency unit (e.g., paise)
    currency: string;
    status: 'success' | 'failed' | 'refunded';
    type: 'one_time' | 'subscription_charge' | 'subscription_renewal';
    invoiceUrl?: string; // Optional: Link to Razorpay Invoice or Receipt
    planId?: string;
    description?: string; // Human readable description (e.g. "Pro Power Plan - Renewal")
    createdAt: Date;
}

const TransactionSchema = new Schema<ITransaction>(
    {
        userId: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
        razorpayPaymentId: { type: String }, // Optional now
        razorpayOrderId: { type: String },
        razorpaySubscriptionId: { type: String, index: true },
        paypalSubscriptionId: { type: String, index: true },
        amount: { type: Number, required: true },
        currency: { type: String, required: true },
        status: { type: String, enum: ['success', 'failed', 'refunded'], required: true, default: 'success' },
        type: { type: String, enum: ['one_time', 'subscription_charge', 'subscription_renewal'], required: true },
        invoiceUrl: { type: String },
        planId: { type: String },
        description: { type: String }
    },
    {
        timestamps: true // Automatically adds createdAt and updatedAt
    }
);

// Indexes
TransactionSchema.index({ userId: 1, createdAt: -1 }); // Fast billing history lookup

const Transaction = mongoose.model<ITransaction>('Transaction', TransactionSchema);

export default Transaction;
