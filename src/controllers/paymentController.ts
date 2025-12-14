import { type Request, type Response } from 'express';
import crypto from 'crypto';
import { getPricingForCountry, detectCountry, createRazorpayOrder, verifyRazorpaySignature } from '../services/paymentService.js';
import { addTokens } from '../services/tokenService.js';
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
        const ip = (req.headers['x-forwarded-for'] as string) || req.socket.remoteAddress || '';
        const userAgent = (req.headers['user-agent'] || '');
        const isApple = /Mac|iPhone|iPad|iPod/i.test(userAgent);

        let countryCode = detectCountry(ip as string);

        // Monetization Rule: Apple users always pay Global Pricing
        if (isApple) {
            // We can pass a flag or just force 'US' which defaults to Global in logic
            // But let's be explicit in the service if possible, or just mock 'US'
            countryCode = 'US';
        }

        const pricing = getPricingForCountry(countryCode);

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
        console.log("Auth Object:", auth);
        const userId = auth?.userId;

        if (!userId) {
            res.status(401).json({ error: 'Unauthorized: No User ID found' });
            return;
        }

        if (!planId || !amount || !currency) {
            res.status(400).json({ error: 'Missing required fields' });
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
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature, planTokens, planName } = req.body;

        if (!process.env.RAZORPAY_KEY_SECRET) {
            console.error("CRITICAL: RAZORPAY_KEY_SECRET is not set in environment variables!");
            res.status(500).json({ error: "Server misconfiguration: Payment Secret Missing" });
            return;
        }

        const sign = razorpay_order_id + "|" + razorpay_payment_id;
        const expectedSign = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
            .update(sign.toString())
            .digest("hex");

        if (razorpay_signature === expectedSign) {
            // Payment Success
            const userId = req.auth?.userId;
            if (!userId) {
                console.error("Verify Payment: Missing User ID");
                res.status(400).json({ error: 'User ID missing during verification' });
                return;
            }

            const user = await User.findOne({ googleId: userId });
            if (user) {
                user.tokens += planTokens || 0;

                // Update Tier Logic & Expiry
                if (planName === 'Pro Power Plan') user.tier = 'Tier1';
                else if (planName === 'Standard Plan' || planName === 'Global Standard') user.tier = 'Tier2';

                // Set Subscription Dates
                const now = new Date();
                const expiry = new Date(now);
                expiry.setDate(expiry.getDate() + 30); // 30 Days validity

                user.subscriptionDate = now;
                user.subscriptionEndDate = expiry;
                user.autoRenew = true; // Assume auto-renew is desired on purchase

                await user.save();
            }
            res.status(200).json({ success: true, message: 'Payment verified, tokens added, and tier updated!' });
        } else {
            console.error("Signature Mismatch:", { expected: expectedSign, received: razorpay_signature });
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
            res.status(400).json({ message: 'User ID missing' });
            return;
        }
        const user = await User.findOne({ googleId: userId });
        if (!user) {
            res.status(404).json({ message: 'User not found' });
            return;
        }

        // Realistic Cancel: Just stop auto-renew, keep benefits until expiry
        user.autoRenew = false;

        // In a real app with Razorpay Subscriptions, we would call:
        // await razorpay.subscriptions.cancel(user.subscriptionId);

        await user.save();
        res.status(200).json({
            message: 'Auto-renewal turned off. Your plan remains active until the end of the billing period.',
            expiry: user.subscriptionEndDate
        });
    } catch (error) {
        console.error("Cancel Subscription Error:", error);
        res.status(500).json({ error: 'Failed to cancel subscription' });
    }
};

export const getKey = async (req: Request, res: Response): Promise<void> => {
    // Return Public Key ID for Client Fallback
    res.status(200).json({ keyId: process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID });
};
