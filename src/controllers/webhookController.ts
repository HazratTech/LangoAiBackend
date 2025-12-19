import { type Request, type Response } from 'express';
import crypto from 'crypto';
import User from '../models/User.js';
import { findPlanConfig } from '../services/paymentService.js';

export const handleRazorpayWebhook = async (req: Request, res: Response): Promise<void> => {
    try {
        // 1. Verify Signature
        const secret = process.env.RAZORPAY_WEBHOOK_SECRET;
        if (!secret) {
            console.error("WEBHOOK ERROR: RAZORPAY_WEBHOOK_SECRET not set");
            res.status(500).send("Server Misconfiguration");
            return;
        }

        const shasum = crypto.createHmac('sha256', secret);
        shasum.update(JSON.stringify(req.body));
        const digest = shasum.digest('hex');
        const signature = req.headers['x-razorpay-signature'];

        // Strict verification
        if (digest !== signature) {
            console.error("Invalid Webhook Signature");
            // Razorpay expects 200 even on failure to stop retries, but we return 400 for security logs
            res.status(400).send("Invalid Signature");
            return;
        }

        // 2. Process Event
        const event = req.body.event;
        const payload = req.body.payload;

        console.log(`📡 Webhook Received: ${event}`);

        if (event === 'subscription.charged') {
            await handleSubscriptionCharged(payload);
        } else if (event === 'subscription.cancelled') {
            await handleSubscriptionCancelled(payload);
        } else if (event === 'payment.captured') {
            // Optional: Backup for one-time orders
            console.log("Payment Captured via Webhook (Info only)");
        }

        res.status(200).json({ status: 'ok' });
    } catch (error) {
        console.error("Webhook Error:", error);
        res.status(500).send("Webhook Failed");
    }
};

async function handleSubscriptionCharged(payload: any) {
    // Determine User by subscription_id or notes
    const sub = payload.subscription.entity;

    // Find Plan Config using the Razorpay Plan ID
    // We use findPlanConfig to look up the plan details based on the Razorpay Plan ID
    const planConfig = findPlanConfig({ razorpayPlanId: sub.plan_id });

    // Try finding user by stored Sub ID first
    let user = await User.findOne({ razorpaySubscriptionId: sub.id });

    // If not found (maybe first charge?), we might have missed saving it during verify?
    // Usually verify happens first. But webhook might race.
    // If user is null, we log error.
    if (!user) {
        console.error(`Subscription Charged for Unknown User. SubID: ${sub.id}`);
        return;
    }

    // Give Rewards (Renew)
    const tokensToAdd = planConfig?.tokens || 0;

    user.tokens = (user.tokens || 0) + tokensToAdd;

    // Extend Expiry
    // subscription.current_end is usually a unix timestamp
    if (sub.current_end) {
        user.subscriptionEndDate = new Date(sub.current_end * 1000);
    } else {
        // Manual 30 day fallback
        const now = new Date();
        now.setDate(now.getDate() + 30);
        user.subscriptionEndDate = now;
    }

    user.subscriptionStatus = 'active';
    await user.save();
    console.log(`✅ Subscription Renewed for ${user.email}. Plan: ${planConfig?.name || 'Unknown'}. Added ${tokensToAdd} tokens.`);
}

async function handleSubscriptionCancelled(payload: any) {
    const sub = payload.subscription.entity;
    const user = await User.findOne({ razorpaySubscriptionId: sub.id });

    if (user) {
        user.subscriptionStatus = 'cancelled';
        user.autoRenew = false;
        // We DO NOT remove access immediately. Expiry date remains valid.
        await user.save();
        console.log(`⚠️ Subscription Cancelled for ${user.email}`);
    }
}
