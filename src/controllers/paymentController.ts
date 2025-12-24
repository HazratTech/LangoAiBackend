import { type Request, type Response } from 'express';
import crypto from 'crypto';
import { getPricingForCountry, detectCountry, createRazorpayOrder, createRazorpaySubscription, cancelRazorpaySubscription, findPlanConfig, fetchRazorpaySubscription } from '../services/paymentService.js';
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
                    // Check if 'immediate' override is requested
                    const forceImmediate = req.body.immediate === true;

                    if (newLevel > currentLevel || forceImmediate) {
                        // UPGRADE or FORCED IMMEDIATE SWITCH:
                        // Mark as upgrade so we cancel the old one AFTER creation.
                        actionType = 'upgrade';
                        startAt = undefined; // Start now
                    } else {
                        // DOWNGRADE / CROSSGRADE / RENEWAL (Default): Queue it
                        // Start AFTER current ends
                        startAt = user.subscriptionEndDate;
                        actionType = 'queue';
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
