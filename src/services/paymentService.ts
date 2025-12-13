import Razorpay from 'razorpay';
import geoip from 'geoip-lite';
import crypto from 'crypto';
import { type Request } from 'express';

// Initialize Razorpay
const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID || '',
    key_secret: process.env.RAZORPAY_KEY_SECRET || '',
});

export const REGIONS = {
    SOUTH_ASIA: ['IN', 'PK', 'BD', 'NP', 'LK'], // India, Pakistan, Bangladesh, Nepal, Sri Lanka
    // Can add more regions later
};

export const PRICING_TIERS = {
    TIER_3: { // South Asia
        currency: 'INR',
        plans: [
            { id: 'apprentice', name: 'Apprentice', amount: 14900, tokens: 150 }, // Amount in paise/cents (149.00)
            { id: 'archmage', name: 'Archmage', amount: 29900, tokens: 400 },
        ]
    },
    TIER_1: { // Global / Standard
        currency: 'USD',
        plans: [
            { id: 'apprentice', name: 'Apprentice', amount: 499, tokens: 400 }, // $4.99
            { id: 'archmage', name: 'Archmage', amount: 999, tokens: 900 }, // $9.99
        ]
    }
};

export const detectCountry = (ip: string): string => {
    // Localhost handling
    if (ip === '::1' || ip === '127.0.0.1') return 'US'; // Default to US for local dev, or 'IN' to test

    const geo = geoip.lookup(ip);
    return geo ? geo.country : 'US';
};

export const getPricingForCountry = (countryCode: string) => {
    if (REGIONS.SOUTH_ASIA.includes(countryCode)) {
        return {
            region: 'South Asia',
            code: countryCode,
            currency: 'INR',
            symbol: '₹',
            plans: PRICING_TIERS.TIER_3.plans
        };
    }

    // Default Global
    return {
        region: 'Global',
        code: countryCode,
        currency: 'USD',
        symbol: '$',
        plans: PRICING_TIERS.TIER_1.plans
    };
};

export const createRazorpayOrder = async (amount: number, currency: string) => {
    const options = {
        amount: amount, // Amount in smallest currency unit (paise/cents)
        currency: currency,
        receipt: `receipt_${Date.now()}`,
    };
    try {
        const order = await razorpay.orders.create(options);
        return order;
    } catch (error) {
        throw error;
    }
};

export const verifyRazorpaySignature = (orderId: string, paymentId: string, signature: string) => {
    const text = orderId + "|" + paymentId;
    const generated_signature = crypto
        .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || '')
        .update(text.toString())
        .digest("hex");

    console.log("Verify Sig Debug:");
    console.log("OrderId:", orderId);
    console.log("PaymentId:", paymentId);
    console.log("Secret (Len):", (process.env.RAZORPAY_KEY_SECRET || '').length);
    console.log("Generated:", generated_signature);
    console.log("Received :", signature);

    return generated_signature === signature;
};
