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
    if (invoiceId) {
        // We can construct it or fetch it. Short URL is safer.
        // Lazy approach: Don't import service to avoid circular deps if any? No, service imports are fine.
        // We need to import fetchRazorpayInvoice from service.
        // Let's rely on constructing it if standard, or fetch.
        // Standard: https://rzp.io/i/[shortcode] but we don't have shortcode.
        // Only fetch if needed.
    }

    // 1. Idempotency Check & Update
    const existingTx = await Transaction.findOne({ razorpayPaymentId: paymentId });
    if (existingTx) {
        console.log(`ℹ️ Payment ${paymentId} already processed. Checking Invoice URL...`);
        if (!existingTx.invoiceUrl && invoiceId) {
            // Need to import/use fetchRazorpayInvoice. I will add import at top of file separately.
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
    // Find Plan Config using the Razorpay Plan ID
    const planConfig = findPlanConfig({ razorpayPlanId: sub.plan_id });

    // Try finding user by stored Sub ID first
    let user = await User.findOne({ razorpaySubscriptionId: sub.id });

    // If not found (maybe first charge?), we might have missed saving it during verify?
    if (!user) {
        console.error(`Subscription Charged for Unknown User. SubID: ${sub.id}`);
        return;
    }

    // Import service for fetching invoice 
    const { fetchRazorpayInvoice } = await import('../services/paymentService.js');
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

    // Update User Atomically
    await User.updateOne(
        { _id: user._id },
        {
            $inc: { tokens: tokensToAdd },
            $set: {
                subscriptionEndDate: newExpiry,
                subscriptionStatus: 'active',
                periodTokensUsed: 0
            }
        }
    );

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
            planId: planConfig?.tier || user.tier,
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
