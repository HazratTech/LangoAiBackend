/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response } from 'express';
import crypto from 'crypto';
import { getPricingForCountry, detectCountry, createRazorpayOrder, createRazorpaySubscription, cancelRazorpaySubscription, findPlanConfig, fetchRazorpaySubscription, PRICING_TIERS } from '../services/paymentService.js';
import User from '../models/User.js';
import Transaction from '../models/Transaction.js';
import TokenLog from '../models/TokenLog.js';

interface AuthRequest extends Request {
    auth?: {
        userId: string;
    };
    user?: {
        uid: string;
    };
}

// Ensure plans are initialized (Lazy load or on startup)
import { ensurePayPalPlans, verifyPayPalSubscription } from '../services/paypalService.js';
// We should run this once on server start ideally, but safe to call here or check cache
// For now, let's assume we run it on startup or manually.


export const getPricing = async (req: Request, res: Response): Promise<void> => {
    try {
        res.setHeader('Cache-Control', 'no-store'); // Prevent caching of pricing/location data
        const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '';
        const userAgent = (req.headers['user-agent'] || '');
        const isApple = /Mac|iPhone|iPad|iPod/i.test(userAgent);

        let countryCode = detectCountry(ip as string);

        const pricing = getPricingForCountry(countryCode, isApple);

        res.status(200).json(pricing);
    } catch (error) {
        console.error('Pricing Error:', error);
        res.status(500).json({ error: 'Failed to fetch pricing' });
    }
};

export const createOrder = async (req: Request, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Create Payment Order'
       #swagger.description = 'Creates a Razorpay order or subscription for the specified plan.'
       #swagger.requestBody = {
           required: true,
           content: {
               "application/json": {
                   schema: { $ref: "#/components/schemas/CreateOrderRequest" }
               }
           }
       }
       #swagger.responses[200] = {
           description: "Order created successfully",
           schema: {
               id: "order_Kzy...",
               amount: 49900,
               currency: "INR",
               isSubscription: false
           }
       }
    */
    console.log("💰 createOrder Hit!");
    try {
        const { planId, amount, currency } = req.body;

        const auth = (req as any).auth;
        const userId = auth?.userId;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized: No User ID found' });
            return;
        }

        // CHECK: Is this a Subscription Plan?
        // Match by ID + Amount to find correct variant
        const planConfig = findPlanConfig({ planId, amount });

        if (planConfig && planConfig.razorpayPlanId) {
            // Fetch User to check current status
            const user = await User.findOne({ googleId: userId as string });
            let startAt: Date | undefined = undefined;
            let actionType = 'new'; // 'new', 'upgrade', 'queue'

            if (user) {
                const TIER_LEVELS: any = { 'Free': 0, 'Tier1': 1, 'Tier2': 2, 'Tier3': 3 };
                const currentLevel = TIER_LEVELS[user.tier || 'Free'];
                const newLevel = TIER_LEVELS[planConfig.tier || 'Free'];

                // Fix: Include 'cancelled' users if they still have time left
                // This prevents "Renew" from starting immediately if they still have access
                const hasRemainingTime = user.subscriptionEndDate && user.subscriptionEndDate > new Date();
                const canQueue = ['active', 'cancelled'].includes(user.subscriptionStatus || '') && hasRemainingTime;

                if (canQueue) {
                    const forceImmediate = req.body.immediate === true;
                    const explicitQueue = req.body.immediate === false;

                    // PRIORITIZE EXPLICIT REQUESTS
                    if (forceImmediate) {
                        // Explicit Immediate
                        actionType = 'upgrade'; // Kept 'upgrade' to trigger cancel-logic below
                        startAt = undefined;
                    } else if (explicitQueue) {
                        // Explicit Schedule (User clicked "Schedule" in modal)
                        actionType = 'queue';
                        startAt = user.subscriptionEndDate;
                        console.log(`Explicitly Scheduling Switch for: ${startAt}`);
                    } else {
                        // FALLBACK DEFAULT LOGIC (If no preference sent)
                        if (newLevel > currentLevel) {
                            // Upgrade -> Default to Immediate
                            actionType = 'upgrade';
                            startAt = undefined;
                        } else {
                            // Downgrade/Renewal -> Default to Queue
                            actionType = 'queue';
                            startAt = user.subscriptionEndDate;
                        }
                    }

                    if (actionType === 'queue') {
                        console.log(`Queueing new sub to start at: ${startAt}`);
                    }
                }

                // Create SUBSCRIPTION
                console.log(`Creating Subscription for Plan: ${planId} (${planConfig.razorpayPlanId}) User: ${userId}`);
                const sub = await createRazorpaySubscription(planConfig.razorpayPlanId, userId, startAt);

                // POST-CREATION OPTIMIZATION:
                // If this was an upgrade OR a queue event, we must Cancel the old one.
                // - Upgrade: We cancel so the new one takes over immediately.
                // - Queue: We cancel so the old one DOES NOT RENEW (finishes its partial term).
                // In both cases, "Active" status in database might remain until webhook or expiry, 
                // but we must stop Razorpay from charging the OLD plan again.
                if ((actionType === 'upgrade' || actionType === 'queue') && user.razorpaySubscriptionId && user.subscriptionStatus === 'active') {
                    console.log(`Switching Plan (${actionType}): Cancelling old sub ${user.razorpaySubscriptionId} AFTER successful creation of ${sub.id}`);
                    try {
                        await cancelRazorpaySubscription(user.razorpaySubscriptionId);
                    } catch (e) {
                        console.warn("Failed to cancel old sub during switch", e);
                    }
                }

                res.status(200).json({
                    id: sub.id, // Subscription ID
                    isSubscription: true,
                    currency: currency || 'INR',
                    amount: amount, // Optional for sub
                    actionType: actionType,
                    startAt: startAt
                });
                return;
            }
        }

        // Fallback: One-Time Order
        if (!amount || !currency) {
            res.status(400).json({ error: 'Missing required fields for order' });
            return;
        }

        const order = await createRazorpayOrder(amount, currency);
        res.status(200).json(order);
    } catch (error: any) {
        console.error('Create Order Error:', error);
        res.status(500).json({ error: error.message || 'Failed to create order', details: error });
    }
};

export const verifyPayment = async (req: AuthRequest, res: Response): Promise<void> => {
    /* 
       #swagger.summary = 'Verify Payment Signature'
       #swagger.description = 'Verifies Razorpay signature and activates user plan/tokens.'
       #swagger.requestBody = {
           required: true,
           content: {
               "application/json": {
                   schema: { $ref: "#/components/schemas/VerifyPaymentRequest" }
               }
           }
       }
       #swagger.responses[200] = { description: "Payment verified and processed" }
    */
    try {
        const {
            razorpay_order_id,
            razorpay_payment_id,
            razorpay_signature,
            razorpay_subscription_id,
            planTokens,
            planName
        } = req.body;

        if (!process.env.RAZORPAY_KEY_SECRET) {
            res.status(500).json({ error: "Server misconfiguration: Payment Secret Missing" });
            return;
        }

        let isValid = false;

        // Verify SUBSCRIPTION Signature
        // Format: payment_id + "|" + subscription_id
        if (razorpay_subscription_id) {
            const text = razorpay_payment_id + "|" + razorpay_subscription_id;
            const expectedSign = crypto
                .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
                .update(text.toString())
                .digest("hex");
            isValid = (expectedSign === razorpay_signature);
        }
        // Verify ORDER Signature
        else {
            const sign = razorpay_order_id + "|" + razorpay_payment_id;
            const expectedSign = crypto
                .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
                .update(sign.toString())
                .digest("hex");
            isValid = (razorpay_signature === expectedSign);
        }

        if (isValid) {
            // Payment Success
            const userId = req.auth?.userId;
            if (!userId) {
                res.status(401).json({ error: "Unauthorized" });
                return;
            }

            const user = await User.findOne({ googleId: userId as string });

            if (user) {
                let shouldUpdateProfile = true;

                // Check Subscription Start Time (Prevent Instant Update for Queued Subs)
                if (razorpay_subscription_id) {
                    try {
                        const sub = await fetchRazorpaySubscription(razorpay_subscription_id);
                        if (sub && sub.start_at) {
                            const startAt = new Date(sub.start_at * 1000);
                            const now = new Date();
                            // If start time is more than 5 minutes in future, it's QUEUED
                            if (startAt.getTime() > (now.getTime() + 5 * 60 * 1000)) {
                                console.log(`Subscription ${razorpay_subscription_id} is QUEUED for ${startAt}. Skipping immediate profile update.`);
                                shouldUpdateProfile = false;

                                // Save Queue Details
                                user.queuedSubscriptionId = razorpay_subscription_id;
                                user.queuedStartDate = startAt;
                                // Map Plan Name to ID for UI
                                if (planName === 'Pro Power Plan') user.queuedPlanId = 'tier2';
                                else if (planName === 'Standard Plan' || planName === 'Global Standard') user.queuedPlanId = 'tier1';

                                await user.save();
                            }
                        }
                    } catch (err) {
                        console.error("Failed to check subscription status", err);
                    }
                }

                if (shouldUpdateProfile) {
                    user.tokens += planTokens || 0;

                    // Fallback Tier Update (since we might not have exact plan details here if it was client-side driven for verification)
                    if (planName === 'Pro Power Plan') user.tier = 'Tier2';
                    else if (planName === 'Standard Plan' || planName === 'Global Standard') user.tier = 'Tier1';

                    const now = new Date();
                    const expiry = new Date(now);
                    expiry.setDate(expiry.getDate() + 30);

                    user.subscriptionDate = now;
                    user.subscriptionEndDate = expiry;
                    user.autoRenew = !!razorpay_subscription_id;

                    // Store Subscription Details
                    if (razorpay_subscription_id) {
                        user.razorpaySubscriptionId = razorpay_subscription_id;
                        user.subscriptionStatus = 'active';
                        // We can't easily get razorpayPlanId here without looking up, but it's optional for now
                        // We can't easily get razorpayPlanId here without looking up, but it's optional for now
                    }


                    // Reset Usage Tracking on New Subscription/Renewal
                    user.periodTokensUsed = 0;

                    await user.save();

                    // Log Token Addition (Audit Trail)
                    if (planTokens && planTokens > 0) {
                        try {
                            await TokenLog.create({
                                userId: user._id,
                                action: 'purchase',
                                amount: planTokens,
                                description: `Purchase: ${planName}`,
                                timestamp: new Date()
                            });
                        } catch (logErr) {
                            console.error("Failed to log token purchase audit:", logErr);
                        }
                    }

                    // Create Transaction Record (Ledger)
                    try {
                        // Lookup Plan to get correct amount
                        let txAmount = 0;
                        // normalize planName for lookup if needed, or iterate
                        // We can't strictly lookup by name in findPlanConfig easily without custom logic, 
                        // but we can map known names or use the planId map we just did.

                        let planIdForConfig = '';
                        if (planName === 'Pro Power Plan') planIdForConfig = 'pro';
                        else if (planName === 'Standard Plan' || planName === 'Global Standard') planIdForConfig = 'standard';

                        // Check emerging vs global? 
                        // We can try to look it up.
                        // Ideally we pass 'amount' from client verify body.
                        // But let's fallback to looking up by name in the PaymentService pricing constant if possible?
                        // SIMPLER: Client sends amount in verify body.
                        // BACKEND FIX: fetch the subscription to get the amount?
                        // let sub = await fetchRazorpaySubscription(razorpay_subscription_id); if(sub) txAmount = sub.plan_amount... assuming?

                        // Let's use the plan lookup we did for 'tier'
                        if (user.tier === 'Tier1') txAmount = 59900; // Generic fallback
                        if (user.tier === 'Tier2') txAmount = 129900;

                        // BETTER: Fetch subscription from Razorpay to be 100% accurate on what was charged
                        if (razorpay_subscription_id) {
                            // We already fetched it potentially in line 174 if we added it there?
                            // Let's just fetch it again or move the fetch up if we want to be efficient.
                            // For now, let's just assume valid amount if we can.
                            // Actually the webhook will update this with correct amount later?
                            // The user SAW it as 0. The webhook MIGHT HAVE skipped it because it saw "existingTx".
                            // My previous webhook fix UPDATES invoiceUrl but didn't update amount.

                            // Let's fix verifyPayment to just guess correctly or fetch.
                            // Fetching is safest.
                            const subDetails = await fetchRazorpaySubscription(razorpay_subscription_id);
                            // subDetails doesn't strictly have amount, it has plan_id.
                            // We can use findPlanConfig({ razorpayPlanId: subDetails.plan_id })
                            if (subDetails) {
                                const pConfig = findPlanConfig({ razorpayPlanId: subDetails.plan_id });
                                if (pConfig) txAmount = pConfig.amount;
                            }
                        }

                        await Transaction.create({
                            userId: user._id,
                            razorpayPaymentId: razorpay_payment_id,
                            razorpayOrderId: razorpay_order_id,
                            razorpaySubscriptionId: razorpay_subscription_id,
                            amount: txAmount,
                            currency: 'INR',
                            status: 'success',
                            type: razorpay_subscription_id ? 'subscription_charge' : 'one_time',
                            planId: user.tier,
                            description: `Payment for ${planName}`,
                        });
                        console.log("📝 Transaction Logged");
                    } catch (txErr) {
                        console.error("Failed to log transaction:", txErr);
                    }
                } else {
                    console.log("Future Subscription Verified. Mandate Active. Waiting for webhook to start benefits.");
                }
            }
            res.status(200).json({ success: true, message: 'Payment verified, ecosystem updated.' });
        } else {
            console.error("Signature Mismatch");
            res.status(400).json({ error: "Invalid payment signature" });
        }

    } catch (error) {
        console.error('Verify Payment Error:', error);
        res.status(500).json({ error: 'Payment verification failed' });
    }
};

export const cancelSubscription = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const userId = req.auth?.userId;
        if (!userId) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }

        const user = await User.findOne({ googleId: userId as string });

        if (!user) {
            res.status(404).json({ message: 'User not found' });
            return;
        }

        // 1. If it's a Real Razorpay Sub, cancel via API
        if (user.razorpaySubscriptionId && (user.subscriptionStatus === 'active' || user.subscriptionStatus === 'past_due')) {
            try {
                await cancelRazorpaySubscription(user.razorpaySubscriptionId);
                user.subscriptionStatus = 'cancelled';
            } catch (apiError) {
                console.warn("Failed to cancel on Razorpay (might already be cancelled):", apiError);
                // Continue to update local state anyway
            }
        }
        // 2. If it's a PayPal Sub, cancel via API
        else if (user.paypalSubscriptionId && (user.subscriptionStatus === 'active' || user.subscriptionStatus === 'past_due')) {
            try {
                await import('../services/paypalService.js').then(m => m.cancelPayPalSubscription(user.paypalSubscriptionId!));
                user.subscriptionStatus = 'cancelled';
            } catch (apiError) {
                console.warn("Failed to cancel on PayPal:", apiError);
            }
        }

        // 2. Update Local State
        user.autoRenew = false;

        await user.save();

        res.status(200).json({
            message: 'Subscription cancelled. You retain access until the end of the billing period.',
            expiry: user.subscriptionEndDate
        });
    } catch (error) {
        console.error("Cancel Subscription Error:", error);
        res.status(500).json({ error: 'Failed to cancel subscription' });
    }
};

export const cancelQueuedSubscription = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const userId = req.auth?.userId;
        if (!userId) {
            res.status(401).json({ message: 'Unauthorized' });
            return;
        }

        const user = await User.findOne({ googleId: userId as string });
        if (!user || !user.queuedSubscriptionId) {
            res.status(404).json({ message: 'No queued subscription found' });
            return;
        }

        // Check Provider based on ID format (PayPal uses I-..., Razorpay uses sub_...)
        const isPayPal = user.queuedSubscriptionId.startsWith('I-');

        try {
            if (isPayPal) {
                await import('../services/paypalService.js').then(m => m.cancelPayPalSubscription(user.queuedSubscriptionId!));
            } else {
                await cancelRazorpaySubscription(user.queuedSubscriptionId);
            }
        } catch (e) {
            console.warn(`Failed to cancel queued sub (${isPayPal ? 'PayPal' : 'Razorpay'}), removing local record anyway`, e);
        }

        // Clear Local State
        await User.updateOne(
            { _id: user._id },
            { $unset: { queuedSubscriptionId: 1, queuedPlanId: 1, queuedStartDate: 1 } }
        );

        res.status(200).json({ success: true, message: 'Scheduled change cancelled.' });

    } catch (error) {
        console.error("Cancel Queued Error:", error);
        res.status(500).json({ error: 'Failed to cancel scheduled change' });
    }
};

export const getKey = async (req: Request, res: Response): Promise<void> => {
    // Return Public Keys for Client Fallback (Runtime Config)
    res.status(200).json({
        keyId: process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID,
        paypalClientId: process.env.PAYPAL_CLIENT_ID || process.env.NEXT_PUBLIC_PAYPAL_CLIENT_ID
    });
};

export const getPaymentHistory = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const userId = req.auth?.userId;
        console.log(`[PaymentHistory] Fetching for Clerk ID: ${userId}`);

        if (!userId) {
            res.status(401).json({ error: "Unauthorized" });
            return;
        }

        const user = await User.findOne({ googleId: userId as string });
        if (!user) {
            console.error(`[PaymentHistory] User not found for Clerk ID: ${userId}`);
            res.status(404).json({ error: "User not found" });
            return;
        }

        console.log(`[PaymentHistory] Found User: ${user._id} (Tier: ${user.tier})`);

        const transactions = await Transaction.find({ userId: user._id })
            .sort({ createdAt: -1 }) // Newest first
            .limit(50); // Limit to last 50 for now

        console.log(`[PaymentHistory] Found ${transactions.length} transactions for user ${user._id}`);
        res.status(200).json({ transactions });
    } catch (error) {
        console.error("Fetch History Error:", error);
        res.status(500).json({ error: "Failed to fetch payment history" });
    }
};

// ==========================================
// PAYPAL INTEGRATION
// ==========================================

export const createPayPalSubscription = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { planId, immediate } = req.body; // 'standard' or 'pro', immediate flag
        const userId = req.auth?.userId;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        // 1. Detect Region & Get Plan Config
        const ip = req.ip || '127.0.0.1';
        const { detectCountry, getPricingForCountry } = await import('../services/paymentService.js');
        const country = detectCountry(ip);
        const pricing = getPricingForCountry(country);

        const planConfig = pricing.plans.find(p => p.id === planId);

        if (!planConfig) {
            res.status(400).json({ error: 'Invalid Plan ID for your region' });
            return;
        }

        let paypalPlanId = planConfig.paypalPlanId;

        // Fallback: Auto-Generate if Plan ID is missing in Env
        if (!paypalPlanId || paypalPlanId.includes('PLACEHOLDER')) {
            console.log(`⚠️ Plan ID missing for ${planConfig.name}. Auto-generating...`);

            // Determine Prefix
            const { REGIONS } = await import('../services/paymentService.js');
            const { ensurePayPalPlans } = await import('../services/paypalService.js');

            const isEmerging = REGIONS.EMERGING_MARKETS.includes(country) && country !== 'IN';
            const prefix = isEmerging ? 'EMERGING_USD' : 'GLOBAL';

            // Create/Get Plans
            const generatedPlans = await ensurePayPalPlans();
            paypalPlanId = generatedPlans[`${prefix}_${planId}`];
        }

        if (!paypalPlanId) {
            res.status(500).json({ error: 'PayPal Plan Configuration Failed' });
            return;
        }

        // 3. Check for Existing Subscription (Upgrade/Downgrade Logic)
        const user = await User.findOne({ googleId: userId as string });
        let startTime: string | undefined = undefined;

        if (user && user.paypalSubscriptionId) {
            // Check if user still has valid days left
            const hasRemainingTime = user.subscriptionEndDate && user.subscriptionEndDate > new Date();

            console.log(`[PayPal DEBUG] Upgrade Logic Check:`);
            console.log(` - Immediate Flag: ${immediate}`);
            console.log(` - Subscription End Date: ${user.subscriptionEndDate}`);
            console.log(` - Has Remaining Time: ${hasRemainingTime}`);

            // LOGIC:
            // If user wants 'Immediate' switch OR they have no time left -> Start Now (default) & Cancel Old (LATER).
            // If user wants 'Scheduled' (default for downgrade) AND has time left -> Start Future & Cancel Old (LATER).

            if (hasRemainingTime && !immediate) {
                // SCHEDULED SWITCH
                // Start the new one when the old one ends
                startTime = user.subscriptionEndDate!.toISOString();
                console.log(`[PayPal] Scheduling new sub ${planId} to start at ${startTime}`);

                // IMPORTANT: We do NOT cancel here anymore. We wait for successful payment confirmation.
            } else {
                // IMMEDIATE SWITCH (Upgrade or Choice)
                console.log(`[PayPal] Immediate switch to ${planId}. Old sub will be cancelled after verification.`);
            }

            // removed premature cancellation
        }

        // 4. Return Plan ID + Start Time to Client
        // The Client (PayPal Buttons) needs the 'plan_id' to trigger the popup
        // The 'start_time' is passed in the createSubscription callback on client side?
        // NO. The Client SDK `actions.subscription.create` takes `plan_id` and `start_time`.
        // So we must return `startTime` to the frontend.

        res.status(200).json({
            paypalPlanId: paypalPlanId,
            planName: planConfig.name,
            startTime: startTime // ISO String or undefined
        });

    } catch (error) {
        console.error("Create PayPal Sub Error:", error);
        res.status(500).json({ error: 'Failed to initiate PayPal subscription' });
    }
};

export const verifyPayPalSubscriptionEndpoint = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { subscriptionId, planId } = req.body;
        const userId = req.auth?.userId;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }

        // 1. Verify with PayPal
        const subDetails = await verifyPayPalSubscription(subscriptionId);
        if (!subDetails || subDetails.status !== 'ACTIVE') {
            res.status(400).json({ error: 'Subscription not active or verification failed' });
            return;
        }

        // 2. Update User
        const user = await User.findOne({ googleId: userId as string });
        if (!user) return;

        // Force GLOBAL Plan Config for PayPal (Correct Price/Currency)
        const planConfig = PRICING_TIERS.GLOBAL.plans.find(p => p.id === planId);

        // Capture OLD Subscription ID for safe cancellation later
        const oldPayPalSubId = user.paypalSubscriptionId;

        let actionTaken = 'activated';

        // CHECK START TIME (Queue Logic)
        if (subDetails.start_time) {
            const startTime = new Date(subDetails.start_time);
            const now = new Date();
            // If start time is > 5 mins in future, it is Queued
            if (startTime.getTime() > (now.getTime() + 5 * 60 * 1000)) {
                console.log(`[PayPal] Subscription starts in future (${startTime.toISOString()}). Queueing.`);

                user.queuedSubscriptionId = subscriptionId;
                user.queuedStartDate = startTime;

                // Map Plan ID to Schema Enum using Configuration Tier
                // planConfig.tier is 'Tier1' | 'Tier2'
                console.log(`[PayPal] Queueing Plan: ${planId} (Config Tier: ${planConfig?.tier})`);

                if (planConfig?.tier === 'Tier2') user.queuedPlanId = 'tier2';
                else if (planConfig?.tier === 'Tier1') user.queuedPlanId = 'tier1';
                else user.queuedPlanId = planId; // Fallback

                // CRITICAL: Prevent Double Renewal by cancelling the OLD subscription's auto-renewal
                if (oldPayPalSubId && oldPayPalSubId !== subscriptionId) {
                    try {
                        console.log(`[PayPal] Cancelling OLD Subscription (Planned Switch): ${oldPayPalSubId}`);
                        // We rely on dynamic import or existing import if available
                        await import('../services/paypalService.js').then(m => m.cancelPayPalSubscription(oldPayPalSubId));
                    } catch (e) {
                        console.error("Failed to cancel old sub during queue:", e);
                    }
                }

                await user.save();

                res.status(200).json({ success: true, message: 'Subscription Scheduled', action: 'queued', startTime });
                return;
            }
        }

        // IMMEDIATE ACTIVATION
        user.paypalSubscriptionId = subscriptionId;
        user.subscriptionProvider = 'paypal';
        user.subscriptionStatus = 'active';
        user.autoRenew = true;
        user.tier = planConfig?.tier as any || 'Tier1';
        user.tokens += planConfig?.tokens || 0;

        // Set Expiry (e.g. 30 days or based on next_billing_time from PayPal)
        user.subscriptionDate = new Date();
        user.subscriptionEndDate = subDetails.billing_info?.next_billing_time
            ? new Date(subDetails.billing_info.next_billing_time)
            : new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

        // SAFE CANCELLATION LOGIC
        // 1. Cancel previous Razorpay if exists
        if (user.razorpaySubscriptionId) {
            try {
                await cancelRazorpaySubscription(user.razorpaySubscriptionId);
                // @ts-ignore
                user.razorpaySubscriptionId = undefined;
            } catch (e) { }
        }

        // 2. Cancel previous PayPal if exists AND it is NOT the one we just verified
        // (This happens when we upgrade/crossgrade efficiently)
        if (oldPayPalSubId && oldPayPalSubId !== subscriptionId) {
            try {
                console.log(`[PayPal] Cancelling OLD Active Subscription (Upgrade): ${oldPayPalSubId}`);
                await import('../services/paypalService.js').then(m => m.cancelPayPalSubscription(oldPayPalSubId));
            } catch (e) {
                console.error("Failed to cancel old PayPal sub during immediate switch", e);
            }
        }


        await user.save();

        // 3. Log Transaction
        // For PayPal, planConfig.amount is already in cents (e.g., 699 for $6.99)
        // If we want to store it as a human-readable number or keep consistency?
        // Razorpay stores 49900 for 499 INR. 
        // PayPal should store 6.99 or 699?
        // Frontend likely divides by 100. So 699 is correct for $6.99.
        await Transaction.create({
            userId: user._id,
            paypalSubscriptionId: subscriptionId,
            amount: planConfig?.amount || 0,
            currency: 'USD',
            status: 'success',
            type: 'subscription_charge',
            planId: user.tier,
            description: `PayPal Subscription: ${planConfig?.name}`
        });

        res.status(200).json({ success: true, message: 'PayPal Subscription Activated', action: 'activated' });

    } catch (error) {
        console.error("Verify PayPal Error:", error);
        res.status(500).json({ error: 'Verification failed' });
    }
};
