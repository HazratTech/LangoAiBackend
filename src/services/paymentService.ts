import Razorpay from 'razorpay';
import geoip from 'geoip-lite';
import crypto from 'crypto';
import { type Request } from 'express';

// Initialize Razorpay
const razorpay = new Razorpay({
    key_id: process.env.RAZORPAY_KEY_ID || '',
    key_secret: process.env.RAZORPAY_KEY_SECRET || '',
});

// Comprehensive list for Southeast Asia & Africa ( Emerging Markets )
export const REGIONS = {
    EMERGING_MARKETS: [
        'IN', 'PK', 'BD', 'NP', 'LK', // South Asia
        'ID', 'PH', 'VN', 'TH', 'MY', 'KH', 'LA', 'MM', // SE Asia
        'NG', 'KE', 'ZA', 'EG', 'GH', 'TZ', 'UG', 'MA', 'DZ' // Africa (Major)
    ]
};

export const PRICING_TIERS = {
    EMERGING: { // SE Asia & Africa
        currency: 'INR', // Using INR as base for simplicity in Razorpay for these regions or specific currency? 
        // Razorpay handles currency conversion but charging INR to a Nigerian card might be weird. 
        // User specified "₹149/month (~$1.80)" for this group. 
        // If the user wants to charge INR for all these countries, we use INR.
        currencyCode: 'INR',
        plans: [
            { id: 'standard', name: 'Standard Plan', amount: 14900, tokens: 300, description: '300 AI Interactions' },
            { id: 'pro', name: 'Pro Power Plan', amount: 49900, tokens: 1500, description: '1,500 AI Interactions' },
        ]
    },
    GLOBAL: { // US, EU, Rest of World
        currency: 'USD',
        currencyCode: 'USD',
        plans: [
            { id: 'standard', name: 'Global Standard', amount: 699, tokens: 300, description: '300 AI Interactions' }, // $6.99
            { id: 'pro', name: 'Pro Power Plan', amount: 1499, tokens: 1500, description: '1,500 AI Interactions' }, // $14.99
        ]
    }
};

export const detectCountry = (ip: string): string => {
    // Localhost handling
    if (ip === '::1' || ip === '127.0.0.1') return 'US';

    const geo = geoip.lookup(ip);
    return geo ? geo.country : 'US';
};

export const getPricingForCountry = (countryCode: string) => {
    if (REGIONS.EMERGING_MARKETS.includes(countryCode)) {
        return {
            region: 'Southeast Asia & Africa',
            code: countryCode,
            currency: PRICING_TIERS.EMERGING.currency,
            symbol: '₹',
            plans: PRICING_TIERS.EMERGING.plans
        };
    }

    // Default Global
    return {
        region: 'Global',
        code: countryCode,
        currency: PRICING_TIERS.GLOBAL.currency,
        symbol: '$',
        plans: PRICING_TIERS.GLOBAL.plans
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
