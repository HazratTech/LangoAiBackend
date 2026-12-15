/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import mongoose, { type Document, Schema } from 'mongoose';

export interface IUser extends Document {
    email: string;
    displayName?: string;
    googleId?: string;
    avatarUrl?: string;
    role: 'student' | 'admin';
    credits: number;
    tier: 'Free' | 'Tier1' | 'Tier2' | 'Tier3';
    tokens: number;
    subscriptionDate?: Date;
    subscriptionEndDate?: Date;
    autoRenew: boolean;
    // Subscription Tracking
    razorpaySubscriptionId?: string;
    razorpayPlanId?: string;
    // PayPal / Unified
    paypalSubscriptionId?: string;
    paypalPlanId?: string;
    subscriptionProvider: 'razorpay' | 'paypal';

    subscriptionStatus?: 'active' | 'cancelled' | 'expired' | 'past_due';

    // Usage Tracking (For Refunds)
    periodTokensUsed: number;

    // Queued Subscription
    queuedSubscriptionId?: string;
    queuedPlanId?: string;
    queuedStartDate?: Date;

    lastDailyClaim?: Date;
    targetLanguage: string;
    nativeLanguage: string;
    onboardingCompleted: boolean;
    lessonsCompleted: number;
    currentStreak: number;
    lastLogin: Date;
    lastStudyDate?: Date;
    languageProgress: Map<string, { xp: number; level: number; streak: number; lastStudyDate?: Date; currentUnit: number; currentLesson: number }>;
    createdAt: Date;
    updatedAt: Date;
    // Referral
    referralCode?: string;
    referredBy?: string;
    referralCount: number;
    // Ad Rewards
    lastAdWatch?: Date;
    dailyAdCount?: number;
    // Personalization
    learningGoal?: string;
    ageGroup?: string;
    // Privacy & Settings
    isPublic: boolean;
    preferences: {
        notifications: {
            marketing: boolean;
            reminders: boolean;
            weeklyReport: boolean;
        };
    };
}

const UserSchema = new Schema<IUser>(
    {
        email: { type: String, required: true, unique: true },
        displayName: { type: String },
        googleId: { type: String, unique: true, sparse: true },
        avatarUrl: { type: String },
        role: { type: String, enum: ['student', 'admin'], default: 'student' },
        credits: { type: Number, default: 5 }, // Legacy daily free credits (can be deprecated or kept)

        // Monetization Fields
        tier: {
            type: String,
            enum: ['Free', 'Tier1', 'Tier2'],
            default: 'Free'
        },
        tokens: { type: Number, default: 25 }, // Monthly token quota
        subscriptionDate: { type: Date }, // Start date
        subscriptionEndDate: { type: Date }, // Expiry date
        autoRenew: { type: Boolean, default: false }, // User intent

        // Subscription Tracking (New)
        razorpaySubscriptionId: { type: String },
        razorpayPlanId: { type: String },
        // Unified Payment Provider Config
        paypalSubscriptionId: { type: String, sparse: true },
        paypalPlanId: { type: String },
        subscriptionProvider: { type: String, enum: ['razorpay', 'paypal'], default: 'razorpay' },

        subscriptionStatus: { type: String, enum: ['active', 'cancelled', 'expired', 'past_due'], default: 'expired' },

        // Usage Tracking (Reset on Renewal)
        periodTokensUsed: { type: Number, default: 0 },

        // Queued Subscription (Downgrades/Crossgrades)
        queuedSubscriptionId: { type: String },
        queuedPlanId: { type: String },
        queuedStartDate: { type: Date },

        lastDailyClaim: { type: Date }, // For daily rewards verification

        // Referral System
        referralCode: { type: String, unique: true, sparse: true },
        referredBy: { type: String },
        referralCount: { type: Number, default: 0 },

        // Ad Rewards
        lastAdWatch: { type: Date },
        dailyAdCount: { type: Number, default: 0 },

        targetLanguage: { type: String, default: 'Spanish' },
        nativeLanguage: { type: String, default: 'English' },
        onboardingCompleted: { type: Boolean, default: false },
        lessonsCompleted: { type: Number, default: 0 },
        currentStreak: { type: Number, default: 0 },
        lastLogin: { type: Date, default: Date.now },
        lastStudyDate: { type: Date }, // Track last study session for streak

        // Personalization
        learningGoal: { type: String }, // e.g. "Travel", "Career", "Brain Training"
        ageGroup: { type: String }, // e.g. "14-18", "19-24", "25-34"

        // Privacy & Settings
        isPublic: { type: Boolean, default: true },
        preferences: {
            notifications: {
                marketing: { type: Boolean, default: true },
                reminders: { type: Boolean, default: true },
                weeklyReport: { type: Boolean, default: true }
            }
        },

        languageProgress: {
            type: Map,
            of: new Schema({
                xp: { type: Number, default: 0 },
                level: { type: Number, default: 1 },
                streak: { type: Number, default: 0 },
                lastStudyDate: { type: Date }, // Track per-language streak
                currentUnit: { type: Number, default: 0 },
                currentLesson: { type: Number, default: 0 },
                masteredCharacters: { type: [String], default: [] }
            }),
            default: {}
        }
    },
    {
        timestamps: true,
    }
);

const User = mongoose.model<IUser>('User', UserSchema);

export default User;
