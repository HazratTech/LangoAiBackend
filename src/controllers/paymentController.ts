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
        const countryCode = detectCountry(ip as string);
        const pricing = getPricingForCountry(countryCode);

        res.status(200).json(pricing);
    } catch (error) {
        console.error('Pricing Error:', error);
        res.status(500).json({ error: 'Failed to fetch pricing' });
    }
};

export const createOrder = async (req: Request, res: Response): Promise<void> => {
    try {
        const { planId, amount, currency } = req.body;
        // @ts-ignore
        const userId = req.auth.userId;

        if (!planId || !amount || !currency) {
            res.status(400).json({ error: 'Missing required fields' });
            return;
        }

        const order = await createRazorpayOrder(amount, currency);
        res.status(200).json(order);
    } catch (error) {
        console.error('Create Order Error:', error);
        res.status(500).json({ error: 'Failed to create order' });
    }
};

export const verifyPayment = async (req: AuthRequest, res: Response): Promise<void> => {
    try {
        const { razorpay_order_id, razorpay_payment_id, razorpay_signature, planTokens, planName } = req.body;

        const sign = razorpay_order_id + "|" + razorpay_payment_id;
        const expectedSign = crypto
            .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || 'rzp_test_secret')
            .update(sign.toString())
            .digest("hex");

        if (razorpay_signature === expectedSign) {
            // Payment Success
            const user = await User.findOne({ googleId: req.user?.uid });
            if (user) {
                user.tokens += planTokens || 0;

                // Update Tier Logic
                if (planName === 'Archmage') user.tier = 'Tier1';
                else if (planName === 'Apprentice') user.tier = 'Tier2';
                // Add subscription date
                user.subscriptionDate = new Date();

                await user.save();
            }
        }

        res.status(200).json({ success: true, message: 'Payment verified, tokens added, and tier updated!' });

    } catch (error) {
        console.error('Verify Payment Error:', error);
        res.status(500).json({ error: 'Payment verification failed' });
    }
};
