/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import crypto from 'crypto';
import User from '../models/User.js';

export const checkSubscriptionStatus = async (user: any): Promise<any> => {
    if (!user || !user.subscriptionEndDate) return user;

    const now = new Date();

    // Check if subscription end date has passed
    if (now > new Date(user.subscriptionEndDate)) {
        let isModified = false;

        // 1. If user has a queued plan (e.g. scheduled switch)
        if (user.queuedPlanId) {
            console.log(`⏳ Applying queued plan switch for user ${user.googleId}: ${user.queuedPlanId}`);
            if (user.queuedSubscriptionId) {
                user.razorpaySubscriptionId = user.queuedSubscriptionId;
            }
            user.set('queuedPlanId', undefined);
            user.set('queuedSubscriptionId', undefined);
            user.set('queuedStartDate', undefined);
            isModified = true;
        }

        // 2. If subscription autoRenew is false OR status is cancelled/expired and end date has passed
        if (!user.autoRenew || user.subscriptionStatus === 'cancelled' || user.subscriptionStatus === 'expired') {
            if (user.tier !== 'Free' || user.subscriptionStatus !== 'expired') {
                console.log(`📉 Subscription expired for user ${user.googleId}. Downgrading to Free tier.`);
                user.tier = 'Free';
                user.subscriptionStatus = 'expired';
                isModified = true;
            }
        }

        if (isModified) {
            await user.save();
        }
    }

    return user;
};

export const getOrSyncUser = async (clerkId: string): Promise<any> => {
    let user = await User.findOne({ googleId: clerkId });

    if (!user) {
        // Lazy sync/create
        console.log(`Creating new user for Clerk ID: ${clerkId}`);
        user = await User.create({
            googleId: clerkId,
            email: `${clerkId}@clerk.placeholder.com`,
            displayName: 'New Learner',
            credits: 5,
            lessonsCompleted: 0,
            currentStreak: 1,
            lastLogin: new Date(),
            referralCode: crypto.randomBytes(4).toString('hex').toUpperCase()
        });
    } else {
        // Check for subscription expiration on every retrieval
        user = await checkSubscriptionStatus(user);
    }

    return user;
};
