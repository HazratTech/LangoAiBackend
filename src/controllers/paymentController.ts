import { type Request, type Response } from 'express';
import crypto from 'crypto';
import { getPricingForCountry, detectCountry, createRazorpayOrder, createRazorpaySubscription, cancelRazorpaySubscription, findPlanConfig, fetchRazorpaySubscription } from '../services/paymentService.js';
import User from '../models/User.js';

interface AuthRequest extends Request {
    auth?: {
        userId: string;
    };
    user?: {
        uid: string;
    };
}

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
                    if (newLevel > currentLevel) {
                        // UPGRADE: Immediate Switch
                        // Cancel old sub so new one can take over
                        // Only try to cancel if it's actually active in Razorpay's eyes (not already cancelled locally)
                        if (user.subscriptionStatus === 'active' && user.razorpaySubscriptionId) {
                            console.log(`Upgrading: Cancelling old sub ${user.razorpaySubscriptionId}`);
                            try {
                                await cancelRazorpaySubscription(user.razorpaySubscriptionId);
                            } catch (e) {
                                console.warn("Failed to cancel old sub during upgrade", e);
                            }
                        }
                        actionType = 'upgrade';
                    } else {
                        // DOWNGRADE / CROSSGRADE / RENEWAL: Queue it
                        // Start AFTER current ends
                        startAt = user.subscriptionEndDate;
                        actionType = 'queue';
                        console.log(`Queueing new sub to start at: ${startAt}`);
                    }
                }
            }

            // Create SUBSCRIPTION
            console.log(`Creating Subscription for Plan: ${planId} (${planConfig.razorpayPlanId}) User: ${userId}`);
            const sub = await createRazorpaySubscription(planConfig.razorpayPlanId, userId, startAt);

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
                    }

                    await user.save();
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
        if (user.razorpaySubscriptionId && user.subscriptionStatus === 'active') {
            try {
                await cancelRazorpaySubscription(user.razorpaySubscriptionId);
                user.subscriptionStatus = 'cancelled';
            } catch (apiError) {
                console.warn("Failed to cancel on Razorpay (might already be cancelled):", apiError);
                // Continue to update local state anyway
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

        // Cancel on Razorpay
        try {
            await cancelRazorpaySubscription(user.queuedSubscriptionId);
        } catch (e) {
            console.warn("Razorpay cancel failed, removing local record anyway", e);
        }

        // Clear Local State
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
    // Return Public Key ID for Client Fallback
    res.status(200).json({ keyId: process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID });
};
