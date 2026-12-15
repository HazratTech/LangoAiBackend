/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { type Request, type Response } from 'express';
import crypto from 'crypto';
import User from '../models/User.js';
import Transaction from '../models/Transaction.js';
import TokenLog from '../models/TokenLog.js';
import WebhookEvent from '../models/WebhookEvent.js';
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

        const eventId = req.headers['x-razorpay-event-id'];

        // 3. Idempotency Check
        if (eventId) {
            const existingEvent = await WebhookEvent.findOne({ eventId });
            if (existingEvent) {
                console.log(`🔄 Duplicate Webhook Event: ${eventId} (${event}). Skipping.`);
                res.status(200).json({ status: 'ok', skipped: true });
                return;
            }
        }

        console.log(`📡 Webhook Received: ${event}`);

        if (event === 'subscription.charged') {
            await handleSubscriptionCharged(payload);
        } else if (event === 'subscription.cancelled') {
            await handleSubscriptionCancelled(payload);
        } else if (event === 'payment.failed') {
            await handlePaymentFailed(payload);
        } else if (event === 'subscription.halted') {
            await handleSubscriptionHalted(payload);
        } else if (event === 'payment.captured') {
            // Optional: Backup for one-time orders
            console.log("Payment Captured via Webhook (Info only)");
        }

        // 4. Mark as Processed
        if (eventId) {
            await WebhookEvent.create({
                eventId: eventId as string,
                eventType: event
            });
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
    const paymentId = payload.payment.entity.id;
    const invoiceId = payload.payment.entity.invoice_id;

    // Fetch Invoice URL if available
    let invoiceUrl = '';
    // We can rely on constructing it or lazy fetch.
    if (invoiceId) {
        // Standard: https://rzp.io/i/[shortcode] but we don't have shortcode.
        // Only fetch if needed.
    }

    // 1. Idempotency Check & Update
    const existingTx = await Transaction.findOne({ razorpayPaymentId: paymentId });
    if (existingTx) {
        console.log(`ℹ️ Payment ${paymentId} already processed. Checking Invoice URL...`);
        if (!existingTx.invoiceUrl && invoiceId) {
            const { fetchRazorpayInvoice } = await import('../services/paymentService.js');
            const invoice = await fetchRazorpayInvoice(invoiceId);
            if (invoice && invoice.short_url) {
                existingTx.invoiceUrl = invoice.short_url;
                await existingTx.save();
                console.log(`✅ Updated Invoice URL for ${paymentId}`);
            }
        }
        return;
    }

    // New Transaction Logic ...
    const planConfig = findPlanConfig({ razorpayPlanId: sub.plan_id });

    // Try finding user by stored Sub ID or Queued ID
    let user = await User.findOne({
        $or: [
            { razorpaySubscriptionId: sub.id },
            { queuedSubscriptionId: sub.id }
        ]
    });

    // FALLBACK: Use Notes metadata if user not found via DB relation (Self-Healing)
    if (!user && sub.notes && sub.notes.userId) {
        console.log(`⚠️ User not found by Sub ID. Attempting lookup via metadata userId: ${sub.notes.userId}`);
        user = await User.findById(sub.notes.userId);

        // Ensure we link this subscription to the user in the update step
        if (user) {
            console.log(`✅ Recovered User: ${user.email} from metadata.`);
        }
    }

    if (!user) {
        console.error(`Subscription Charged for Unknown User. SubID: ${sub.id}`);
        return;
    }

    // Import service for fetching invoice 
    const { fetchRazorpayInvoice, cancelRazorpaySubscription } = await import('../services/paymentService.js');
    if (invoiceId) {
        const invoice = await fetchRazorpayInvoice(invoiceId);
        if (invoice && invoice.short_url) invoiceUrl = invoice.short_url;
    }

    // Give Rewards (Renew)
    const tokensToAdd = planConfig?.tokens || 0;

    // Extend Expiry
    let newExpiry: Date;
    if (sub.current_end) {
        newExpiry = new Date(sub.current_end * 1000);
    } else {
        const now = new Date();
        now.setDate(now.getDate() + 30);
        newExpiry = now;
    }

    // Construct Update Query atomic
    // Construct Update Query atomic
    const updateQuery: any = {
        $inc: { tokens: tokensToAdd },
        $set: {
            subscriptionEndDate: newExpiry,
            subscriptionStatus: 'active',
            periodTokensUsed: 0
        }
    };

    // SELF-HEALING: If ID invalid/missing (e.g. verify failed), force update it now
    if (user.razorpaySubscriptionId !== sub.id && user.queuedSubscriptionId !== sub.id) {
        console.log(`Self-Healing: Updating Razorpay Sub ID from ${user.razorpaySubscriptionId} to ${sub.id}`);
        updateQuery.$set.razorpaySubscriptionId = sub.id;
        updateQuery.$set.tier = planConfig?.tier || 'Tier1'; // Fallback to assumed tier
        updateQuery.$set.autoRenew = true;
    }

    // QUEUED TRANSITION LOGIC
    if (user.queuedSubscriptionId === sub.id) {
        console.log(`🚀 ACTIVATING SCHEDULED RAZORPAY PLAN: ${sub.id}`);

        const oldSubId = user.razorpaySubscriptionId;

        updateQuery.$set.razorpaySubscriptionId = sub.id;
        updateQuery.$set.tier = planConfig?.tier || 'Tier1';
        updateQuery.$set.autoRenew = true;

        updateQuery.$unset = {
            queuedSubscriptionId: "",
            queuedPlanId: "",
            queuedStartDate: ""
        };

        // Cancel Old Subscription to prevent Double Billing
        if (oldSubId && oldSubId !== sub.id) {
            try {
                await cancelRazorpaySubscription(oldSubId);
                console.log(`✅ Cancelled Old Razorpay Sub: ${oldSubId}`);
            } catch (e) {
                console.error("Failed to cancel old Razorpay sub during transition", e);
            }
        }
    }

    // Update User Atomically
    await User.updateOne({ _id: user._id }, updateQuery);

    // LOG TOKEN ADDITION (Audit Trail)
    if (tokensToAdd > 0) {
        try {
            await TokenLog.create({
                userId: user._id,
                action: 'subscription_renewal',
                amount: tokensToAdd,
                description: `Renewal: ${planConfig?.name || 'Unknown'}`,
                timestamp: new Date()
            });
        } catch (logErr) {
            console.error("Failed to log renewal audit:", logErr);
        }
    }

    console.log(`✅ Subscription Renewed for ${user.email}. Plan: ${planConfig?.name || 'Unknown'}. Added ${tokensToAdd} tokens.`);

    // Log Transaction
    try {
        await Transaction.create({
            userId: user._id,
            razorpayPaymentId: paymentId,
            razorpaySubscriptionId: sub.id as string,
            amount: payload.payment.entity.amount,
            currency: payload.payment.entity.currency,
            status: 'success',
            type: 'subscription_renewal',
            planId: planConfig?.tier || user.tier, // Use detected tier or fallback
            description: `Renewal for ${planConfig?.name || 'Unknown Plan'}`,
            invoiceUrl: invoiceUrl
        });
    } catch (e) {
        console.error("Failed to log renewal transaction", e);
    }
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

async function handlePaymentFailed(payload: any) {
    const payment = payload.payment.entity;
    console.log(`❌ Payment Failed: ${payment.id}`);

    if (payment.subscription_id) {
        const user = await User.findOne({ razorpaySubscriptionId: payment.subscription_id });
        if (user) {
            try {
                await Transaction.create({
                    userId: user._id,
                    razorpayPaymentId: payment.id,
                    razorpayOrderId: payment.order_id,
                    razorpaySubscriptionId: payment.subscription_id,
                    amount: payment.amount,
                    currency: payment.currency,
                    status: 'failed',
                    type: 'subscription_renewal',
                    description: `Payment Failed: ${payment.error_description || 'Unknown Error'}`
                });
            } catch (e) { console.error("Failed to log failed transaction", e); }
        }
    }
}

async function handleSubscriptionHalted(payload: any) {
    const sub = payload.subscription.entity;
    const user = await User.findOne({ razorpaySubscriptionId: sub.id });

    if (user) {
        console.log(`⛔ Subscription Halted (All retries failed) for ${user.email}`);
        user.subscriptionStatus = 'past_due';
        user.autoRenew = false;
        await user.save();
    }
}

// ==========================================
// PAYPAL WEBHOOK HANDLER
// ==========================================

export const handlePayPalWebhook = async (req: Request, res: Response): Promise<void> => {
    try {
        console.log("📡 PayPal Webhook Received");
        // TODO: Implement Strict Signature Verification for Production
        // PayPal requires fetching certs from their URL. 
        // For now, we trust the ID check and use a Secret if we had one set up in dashboard to verify manually?
        // Actually, PayPal webhooks don't use a simple secret hash like Razorpay.
        // We will assume trust for this implementation step, but warn.

        const body = req.body;
        const eventType = body.event_type;
        const resource = body.resource;

        console.log(`PayPal Event: ${eventType}`);

        if (eventType === 'BILLING.SUBSCRIPTION.CANCELLED') {
            await handlePayPalSubscriptionCancelled(resource);
        }
        else if (eventType === 'PAYMENT.SALE.COMPLETED') {
            // This event fires for both initial and recurring payments
            await handlePayPalPaymentCompleted(resource);
        }
        else if (eventType === 'BILLING.SUBSCRIPTION.ACTIVATED') {
            console.log(`PayPal Sub Activated: ${resource.id}`);
        }
        else if (eventType === 'BILLING.SUBSCRIPTION.EXPIRED') {
            await handlePayPalSubscriptionExpired(resource);
        }
        else if (eventType === 'PAYMENT.SALE.DENIED') {
            console.log(`PayPal Payment Denied: ${resource.id}`);
        }

        res.status(200).send("OK");
    } catch (error) {
        console.error("PayPal Webhook Error:", error);
        res.status(500).send("Failed");
    }
};

async function handlePayPalSubscriptionCancelled(resource: any) {
    const subscriptionId = resource.id;

    // Check if it's the Active Sub OR the Queued Sub
    const user = await User.findOne({
        $or: [
            { paypalSubscriptionId: subscriptionId },
            { queuedSubscriptionId: subscriptionId }
        ]
    });

    if (user) {
        // CASE 1: It's the Queued Subscription
        if (user.queuedSubscriptionId === subscriptionId) {
            console.log(`⚠️ PayPal Queued Switch Cancelled: ${subscriptionId} for user ${user.email}`);
            await User.updateOne(
                { _id: user._id },
                { $unset: { queuedSubscriptionId: 1, queuedPlanId: 1, queuedStartDate: 1 } }
            );
        }
        // CASE 2: It's the Active Subscription
        else if (user.paypalSubscriptionId === subscriptionId) {
            console.log(`⚠️ PayPal Active Subscription Cancelled: ${subscriptionId} for user ${user.email}`);
            user.subscriptionStatus = 'cancelled';
            user.autoRenew = false;
            // Don't remove access immediately (valid until end date)
            await user.save();
        }
    } else {
        console.warn(`PayPal Cancel Event for unknown sub: ${subscriptionId}`);
    }
}

async function handlePayPalSubscriptionExpired(resource: any) {
    const subscriptionId = resource.id;
    const user = await User.findOne({ paypalSubscriptionId: subscriptionId });
    if (user) {
        console.log(`🛑 PayPal Subscription Expired: ${subscriptionId}`);
        user.subscriptionStatus = 'expired';
        user.autoRenew = false;
        await user.save();
    }
}

async function handlePayPalPaymentCompleted(resource: any) {
    // resource is a Sale object
    const subscriptionId = resource.billing_agreement_id;
    const amount = resource.amount?.total;
    const currency = resource.amount?.currency;
    const paymentId = resource.id;

    if (!subscriptionId) {
        console.log("PayPal Sale without Subscription ID (One-time?)");
        return;
    }

    // ==========================================
    // 1. DEDUPLICATION (PREVENT DOUBLE BILLING)
    // ==========================================
    // Check if we logged a 'subscription_charge' for this Sub ID recently (last 10 mins).
    // This handles the race condition where `verifyPayPalSub` runs just before this webhook.
    const tenMinutesAgo = new Date(Date.now() - 10 * 60 * 1000);
    const recentInitialTx = await Transaction.findOne({
        paypalSubscriptionId: subscriptionId,
        type: 'subscription_charge', // The initial charge type
        createdAt: { $gte: tenMinutesAgo }
    });

    if (recentInitialTx) {
        console.log(`ℹ️ Duplicate Webhook (Initial Payment): Merging info for ${paymentId}`);
        // Update the initial transaction with the actual PayPal Sale ID (stored in razorpayPaymentId for now)
        if (!recentInitialTx.razorpayPaymentId) {
            recentInitialTx.razorpayPaymentId = paymentId;
            await recentInitialTx.save();
        }
        return; // STOP. Do not add tokens again.
    }

    // Also check generic duplicate for Renewals (Idempotency)
    const isProcessed = await Transaction.exists({ razorpayPaymentId: paymentId });
    if (isProcessed) {
        console.log("Transaction already processed (Idempotency check).");
        return;
    }

    // ==========================================
    // 2. FIND USER & CHECK QUEUED TRANSITION
    // ==========================================
    // Check if this ID belongs to an Active Sub OR a Queued Sub (Scheduled Switch starting now)
    const user = await User.findOne({
        $or: [
            { paypalSubscriptionId: subscriptionId },
            { queuedSubscriptionId: subscriptionId }
        ]
    });

    if (!user) {
        console.error(`PayPal Sale for Unknown User. SubID: ${subscriptionId}`);
        return;
    }

    console.log(`💰 PayPal Payment Recieved for ${user.email}: ${amount} ${currency}`);

    const { PRICING_TIERS } = await import('../services/paymentService.js');
    let planConfig;

    // CASE A: Scheduled Plan Activation (Queued -> Active)
    if (user.queuedSubscriptionId === subscriptionId) {
        console.log(`🚀 ACTIVATING SCHEDULED PLAN: ${subscriptionId}`);

        // 1. Activate Queued Plan ID
        const queuedTierId = user.queuedPlanId; // 'tier1' or 'tier2'

        planConfig = PRICING_TIERS.GLOBAL.plans.find(p => p.tier.toLowerCase() === queuedTierId);

        if (!planConfig) {
            planConfig = PRICING_TIERS.GLOBAL.plans.find(p => p.id === queuedTierId);
        }

        console.log(`✅ Identified New Plan: ${planConfig?.name} (${planConfig?.tier})`);
    }
    // CASE B: Standard Renewal (Active Plan)
    else {
        // Just look up current tier plan
        planConfig = PRICING_TIERS.GLOBAL.plans.find(p => p.tier === user.tier);
        if (!planConfig) {
            planConfig = PRICING_TIERS.GLOBAL.plans.find(p =>
                (user.tier === 'Tier2' && p.tier === 'Tier2') ||
                (user.tier === 'Tier1' && p.tier === 'Tier1')
            );
        }
    }

    // ==========================================
    // 3. PREPARE UPDATE (ATOMIC)
    // ==========================================
    const tokensToAdd = planConfig?.tokens || 0;

    // Extend Expiry
    const now = new Date();
    const newExpiry = new Date(now.setDate(now.getDate() + 30));

    // Construct Update Query
    const updateQuery: any = {
        $inc: { tokens: tokensToAdd },
        $set: {
            subscriptionEndDate: newExpiry,
            subscriptionStatus: 'active',
            periodTokensUsed: 0
        }
    };

    // If implementing Queued -> Active Transition, add specific fields
    if (user.queuedSubscriptionId === subscriptionId) {
        updateQuery.$set.paypalSubscriptionId = subscriptionId;
        updateQuery.$set.tier = planConfig?.tier || 'Tier1';
        updateQuery.$set.autoRenew = true;

        // Use $unset to clear fields atomically and avoid 'undefined' lint errors
        updateQuery.$unset = {
            queuedSubscriptionId: "",
            queuedPlanId: "",
            queuedStartDate: ""
        };

        console.log(`✅ User promoted to ${planConfig?.tier || 'Tier1'}`);
    }

    await User.updateOne({ _id: user._id }, updateQuery);

    // ==========================================
    // 4. LOGGING
    // ==========================================

    // Audit Log
    if (tokensToAdd > 0) {
        try {
            await TokenLog.create({
                userId: user._id,
                action: 'subscription_renewal',
                amount: tokensToAdd,
                description: `PayPal Renewal: ${planConfig?.name}`,
                timestamp: new Date()
            });
        } catch (e) { }
    }

    // Transaction Log
    await Transaction.create({
        userId: user._id,
        paypalSubscriptionId: subscriptionId,
        razorpayPaymentId: paymentId, // Storing PayPal ID here
        amount: parseFloat(amount) * 100, // Normalize to cents (6.99 -> 699)
        currency: currency,
        status: 'success',
        type: 'subscription_renewal',
        planId: user.tier, // Store the Tier
        description: `PayPal Renewal: ${planConfig?.name}`,
        createdAt: new Date() // Explicitly set for timeline
    });

    console.log("✅ PayPal Renewal/Activation Processed Successfully");
}
