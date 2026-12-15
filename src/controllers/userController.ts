/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response } from 'express';
import User from '../models/User.js';
import Transaction from '../models/Transaction.js';
import TokenLog from '../models/TokenLog.js';
import { getOrSyncUser } from '../utils/userSync.js';
import { addTokens } from '../services/tokenService.js';
import { cancelRazorpaySubscription } from '../services/paymentService.js';
import crypto from 'crypto';
import { PRICING_RATES } from '../config/constants.js';

// Helper to sum XP across all languages
const calculateTotalXP = (user: any): number => {
    let total = 0;
    if (user.languageProgress) {
        // Mongoose Map
        if (user.languageProgress instanceof Map) {
            user.languageProgress.forEach((val: any) => {
                total += (val.xp || 0);
            });
        }
        // Fallback for plain object if lean() was used (though we aren't using lean here yet)
        else if (typeof user.languageProgress === 'object') {
            Object.values(user.languageProgress).forEach((val: any) => {
                total += (val.xp || 0);
            });
        }
    }

    // Fallback: If 0 (legacy data), use lessonsCompleted * 10
    if (total === 0 && (user.lessonsCompleted || 0) > 0) {
        return (user.lessonsCompleted || 0) * 10;
    }

    return total;
};

export const getUserStats = async (req: Request, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Get User Stats'
       #swagger.description = 'Returns user dashboard stats including token balance, XP, and streak.'
       #swagger.responses[200] = {
           description: "User stats retrieved",
           schema: {
               tokenBalance: 450,
               xp: 1200,
               streak: 5,
               tier: "Free",
               languageProgress: { Spanish: 15, French: 2 }
           }
       }
    */
    try {
        // @ts-ignore
        const userId = req.auth.userId;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        const user = await getOrSyncUser(userId);

        if (!user) {
            res.status(404).json({ error: 'User not found' });
            return;
        }

        // Backfill Referral Code
        if (!user.referralCode) {
            user.referralCode = crypto.randomBytes(4).toString('hex').toUpperCase();
            await user.save();
        }

        // @ts-ignore
        const userTier = (user.tier as 'Tier1' | 'Tier2') || 'Free';
        const currentModel = PRICING_RATES[userTier]?.model || 'gpt-4o-mini';

        res.status(200).json({
            currentModel: currentModel, // NEW: For Dashboard
            xp: calculateTotalXP(user), // Use canonical calculation
            currentStreak: user.currentStreak,
            lessonsCompleted: user.lessonsCompleted,
            targetLanguage: user.targetLanguage,
            nativeLanguage: user.nativeLanguage,
            languageProgress: user.languageProgress, // Send the map
            displayName: user.displayName || '',
            credits: user.credits, // Legacy
            tokens: user.tokens,
            tier: user.tier,
            lastDailyClaim: user.lastDailyClaim,
            subscriptionEndDate: user.subscriptionEndDate,
            subscriptionStatus: user.subscriptionStatus,
            queuedSubscriptionId: user.queuedSubscriptionId,
            queuedPlanId: user.queuedPlanId,
            queuedStartDate: user.queuedStartDate,
            autoRenew: user.autoRenew,
            referralCode: user.referralCode,
            referralCount: user.referralCount,
            referredBy: user.referredBy,
            dailyAdCount: user.dailyAdCount,
            onboardingCompleted: user.onboardingCompleted,
            isPublic: user.isPublic,
            preferences: user.preferences
        });
    } catch (error) {
        console.error('Stats Error:', error);
        res.status(500).json({ error: 'Failed to fetch stats' });
    }
};

export const getLeaderboard = async (req: Request, res: Response): Promise<void> => {
    try {
        const topUsers = await User.find({})
            .limit(30)
            .select('googleId displayName lessonsCompleted avatarUrl languageProgress targetLanguage currentStreak tier');

        const leaderboard = topUsers.map(u => ({
            googleId: u.googleId,
            displayName: u.displayName || 'Anonymous Learner',
            imageUrl: u.avatarUrl,
            targetLanguage: u.targetLanguage || 'Spanish',
            streak: u.currentStreak || 0,
            tier: u.tier || 'Free',
            lessonsCompleted: u.lessonsCompleted || 0,
            xp: calculateTotalXP(u)
        }));

        // Sort descending by total XP
        leaderboard.sort((a, b) => b.xp - a.xp);

        res.status(200).json(leaderboard.slice(0, 20));
    } catch (error) {
        console.error('Leaderboard Error:', error);
        res.status(500).json({ error: 'Failed to fetch leaderboard' });
    }
};

export const updateProfile = async (req: Request, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Update User Profile'
       #swagger.requestBody = {
           required: true,
           schema: {
               displayName: "John Doe",
               targetLanguage: "Spanish",
               nativeLanguage: "English",
               preferences: { dailyGoal: 15 }
           }
       }
       #swagger.responses[200] = { description: "Profile updated successfully" }
    */
    try {
        // @ts-ignore
        const userId = req.auth.userId;
        const { displayName, targetLanguage, nativeLanguage, onboardingCompleted, learningGoal, ageGroup, isPublic, preferences } = req.body;

        const updates: any = {};
        if (displayName) updates.displayName = displayName;
        if (targetLanguage) updates.targetLanguage = targetLanguage;
        if (nativeLanguage) updates.nativeLanguage = nativeLanguage;
        if (learningGoal) updates.learningGoal = learningGoal;
        if (ageGroup) updates.ageGroup = ageGroup;
        if (typeof onboardingCompleted === 'boolean') updates.onboardingCompleted = onboardingCompleted;

        // Settings Updates
        if (typeof isPublic === 'boolean') updates.isPublic = isPublic;
        if (preferences) {
            // Use dot notation for nested updates to avoid overwriting entire object if partial
            if (typeof preferences.notifications?.marketing === 'boolean') updates['preferences.notifications.marketing'] = preferences.notifications.marketing;
            if (typeof preferences.notifications?.reminders === 'boolean') updates['preferences.notifications.reminders'] = preferences.notifications.reminders;
            if (typeof preferences.notifications?.weeklyReport === 'boolean') updates['preferences.notifications.weeklyReport'] = preferences.notifications.weeklyReport;
        }

        if (Object.keys(updates).length === 0) {
            res.status(400).json({ error: 'No fields to update' });
            return;
        }

        const user = await User.findOneAndUpdate(
            { googleId: userId },
            updates,
            { new: true }
        );

        if (!user) {
            res.status(404).json({ error: 'User not found' });
            return;
        }

        res.status(200).json(user);
    } catch (error) {
        console.error('Profile Update Error:', error);
        res.status(500).json({ error: 'Failed to update profile' });
    }
};

export const claimDailyTokens = async (req: Request, res: Response): Promise<void> => {
    try {
        // @ts-ignore
        const userId = req.auth.userId;
        const user = await User.findOne({ googleId: userId });

        if (!user) {
            res.status(404).json({ error: 'User not found' });
            return;
        }

        const now = new Date();
        const lastClaim = user.lastDailyClaim ? new Date(user.lastDailyClaim) : null;

        // Check if already claimed today (calendar day)
        if (lastClaim && lastClaim.toDateString() === now.toDateString()) {
            res.status(400).json({
                error: 'Come back tomorrow for more free tokens!',
                timeLeftHours: 24 - now.getHours()
            });
            return;
        }

        // Add Tokens & Update Claim Time LOCALLY first
        const REWARD_AMOUNT = 3;
        user.tokens = (user.tokens || 0) + REWARD_AMOUNT;
        user.lastDailyClaim = now;

        // Save Updates (Atomic Document Update)
        await user.save();

        // Independent Logging (using TokenLog explicitly as requested)
        try {
            await TokenLog.create({
                userId: user._id,
                action: 'daily_claim',
                amount: REWARD_AMOUNT,
                timestamp: new Date()
            });
        } catch (logErr) {
            console.warn('Failed to log daily claim:', logErr);
        }

        res.status(200).json({
            success: true,
            message: 'Daily tokens claimed!',
            tokens: user.tokens // Returns NEW balance
        });

    } catch (error) {
        console.error('Daily Claim Error:', error);
        res.status(500).json({ error: 'Failed to claim tokens' });
    }
};

export const adReward = async (req: Request, res: Response): Promise<void> => {
    try {
        // @ts-ignore
        const userId = req.auth.userId;
        const user = await User.findOne({ googleId: userId });

        if (!user) {
            res.status(404).json({ error: 'User not found' });
            return;
        }

        const now = new Date();
        const lastWatch = user.lastAdWatch ? new Date(user.lastAdWatch) : null;

        // Reset count if it's a new day
        if (!lastWatch || lastWatch.getDate() !== now.getDate() || lastWatch.getMonth() !== now.getMonth() || lastWatch.getFullYear() !== now.getFullYear()) {
            user.dailyAdCount = 0;
        }

        // Monitization Rule: Max 2 Ads per day
        if ((user.dailyAdCount || 0) >= 2) {
            res.status(400).json({ error: 'Daily ad limit reached (2/2)' });
            return;
        }

        // Reward Rule: 3 Credits per ad
        await addTokens(user.googleId as string, 3, 'ad_reward');

        // Update tracking
        user.dailyAdCount = (user.dailyAdCount || 0) + 1;
        user.lastAdWatch = now;
        await user.save();

        res.status(200).json({
            success: true,
            message: 'Ad reward claimed! +3 Credits',
            tokens: user.tokens, // Updated balance
            dailyAdCount: user.dailyAdCount
        });

    } catch (error) {
        console.error('Ad Reward Error:', error);
        res.status(500).json({ error: 'Failed to process ad reward' });
    }
};

export const claimReferral = async (req: Request, res: Response): Promise<void> => {
    try {
        // @ts-ignore
        const userId = req.auth.userId;
        const { referralCode } = req.body;

        if (!referralCode) {
            res.status(400).json({ error: 'Referral code is required' });
            return;
        }

        const user = await User.findOne({ googleId: userId });
        if (!user) {
            res.status(404).json({ error: 'User not found' });
            return;
        }

        if (user.referredBy) {
            res.status(400).json({ error: 'You have already claimed a referral code' });
            return;
        }

        // Case insensitive check
        if (user.referralCode?.toUpperCase() === referralCode.toUpperCase()) {
            res.status(400).json({ error: 'You cannot refer yourself' });
            return;
        }

        const referrer = await User.findOne({ referralCode: referralCode.toUpperCase() });
        if (!referrer) {
            res.status(404).json({ error: 'Invalid referral code' });
            return;
        }

        // Apply Rewards: 20 tokens each
        await addTokens(user.googleId as string, 20, 'referral_bonus');
        if (referrer.googleId) {
            await addTokens(referrer.googleId as string, 20, 'referral_reward');
        }

        // Update State
        user.referredBy = referralCode.toUpperCase();
        referrer.referralCount = (referrer.referralCount || 0) + 1;

        await user.save();
        await referrer.save();

        res.status(200).json({ success: true, message: 'Referral claimed! +20 Credits for both of you.' });

    } catch (error) {
        console.error('Referral Claim Error:', error);
        res.status(500).json({ error: 'Failed to claim referral' });
    }
};

export const deleteAccount = async (req: Request, res: Response): Promise<void> => {
    try {
        // @ts-ignore
        const userId = req.auth.userId;
        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        // Find user first to get Mongo ID
        const user = await User.findOne({ googleId: userId });
        if (!user) {
            res.status(404).json({ error: 'User not found' });
            return;
        }



        // DEEP CLEANUP: Fix for orphaned subscriptions (Double Billing Bug)
        // Find ALL subscription IDs ever associated with this user from their transaction history.
        // This catches any "zombie" subscriptions that might be active on Razorpay but not current in our DB.
        const allTransactions = await Transaction.find({
            userId: user._id,
            razorpaySubscriptionId: { $exists: true, $ne: null }
        }).select('razorpaySubscriptionId');

        const allSubIds = new Set<string>();
        // Add current active sub
        if (user.razorpaySubscriptionId) allSubIds.add(user.razorpaySubscriptionId);
        // Add queued sub
        if (user.queuedSubscriptionId) allSubIds.add(user.queuedSubscriptionId);
        // Add historic subs
        allTransactions.forEach(tx => {
            if (tx.razorpaySubscriptionId) allSubIds.add(tx.razorpaySubscriptionId);
        });

        console.log(`Deep Cleanup: Found ${allSubIds.size} potential subscriptions to cancel for user ${user._id}`);

        // Cancel ALL found subscriptions
        for (const subId of allSubIds) {
            try {
                console.log(`Deep Cleanup: Cancelling subscription ${subId}`);
                await cancelRazorpaySubscription(subId);
            } catch (subError) {
                // Ignore "already cancelled" or "not found" errors, log others.
                console.warn(`Deep Cleanup: Failed to cancel sub ${subId} (likely already cancelled)`, subError);
            }
        }

        // Check for queued subscription and cancel it
        if (user.queuedSubscriptionId) {
            try {
                console.log(`Canceling queued subscription ${user.queuedSubscriptionId} for user ${user._id}`);
                await cancelRazorpaySubscription(user.queuedSubscriptionId);
            } catch (queueError) {
                console.error('Failed to cancel queued subscription during account deletion:', queueError);
            }
        }

        // Delete all transactions associated with this user
        await Transaction.deleteMany({ userId: user._id });

        // Delete the user record
        await User.deleteOne({ _id: user._id });

        res.status(200).json({ message: 'Account deleted successfully' });
    } catch (error) {
        console.error('Delete Account Error:', error);
        res.status(500).json({ error: 'Failed to delete account' });
    }
};
