/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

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

export interface PlanConfig {
    id: string;
    name: string;
    amount: number;
    tokens: number;
    tier: string;
    description: string;
    interval?: 'monthly' | 'annual';
    razorpayPlanId?: string;
    paypalPlanId?: string;
    displayAmount?: string;
}

export interface PricingTier {
    currency: string;
    currencyCode: string;
    plans: PlanConfig[];
}

export const PRICING_TIERS: {
    INDIA: PricingTier;
    EMERGING_USD: PricingTier;
    GLOBAL: PricingTier;
    APPLE_INDIA: PricingTier;
} = {
    INDIA: { // India Only (Razorpay INR)
        currency: 'INR',
        currencyCode: 'INR',
        plans: [
            {
                id: 'standard',
                name: 'Standard Plan',
                amount: 14900,
                tokens: 500,
                tier: 'Tier1',
                interval: 'monthly',
                description: '500 AI Practice Credits / month',
                razorpayPlanId: process.env.RAZORPAY_PLAN_EMERGING_STANDARD || ''
            },
            {
                id: 'standard-annual',
                name: 'Standard Plan (Annual)',
                amount: 118800,
                tokens: 6000,
                tier: 'Tier1',
                interval: 'annual',
                displayAmount: '99',
                description: '6,000 AI Credits / year (Save 33%)',
                razorpayPlanId: process.env.RAZORPAY_PLAN_EMERGING_STANDARD_ANNUAL || ''
            },
            {
                id: 'pro',
                name: 'Pro Power Plan',
                amount: 49900,
                tokens: 2500,
                tier: 'Tier2',
                interval: 'monthly',
                description: '2,500 AI Practice Credits / month',
                razorpayPlanId: process.env.RAZORPAY_PLAN_EMERGING_PRO || ''
            },
            {
                id: 'pro-annual',
                name: 'Pro Power Plan (Annual)',
                amount: 399600,
                tokens: 30000,
                tier: 'Tier2',
                interval: 'annual',
                displayAmount: '333',
                description: '30,000 AI Credits / year (Save 33%)',
                razorpayPlanId: process.env.RAZORPAY_PLAN_EMERGING_PRO_ANNUAL || ''
            }
        ]
    },
    EMERGING_USD: { // South East Asia & Africa (PayPal USD)
        currency: 'USD',
        currencyCode: 'USD',
        plans: [
            {
                id: 'standard',
                name: 'Standard Plan',
                amount: 199, // $1.99
                tokens: 500,
                tier: 'Tier1',
                interval: 'monthly',
                description: '500 AI Practice Credits / month',
                paypalPlanId: process.env.PAYPAL_PLAN_EMERGING_STANDARD || ''
            },
            {
                id: 'standard-annual',
                name: 'Standard Plan (Annual)',
                amount: 1548, // $15.48/yr ($1.29/mo)
                tokens: 6000,
                tier: 'Tier1',
                interval: 'annual',
                displayAmount: '1.29',
                description: '6,000 AI Credits / year (Save 35%)',
                paypalPlanId: process.env.PAYPAL_PLAN_EMERGING_STANDARD_ANNUAL || ''
            },
            {
                id: 'pro',
                name: 'Pro Power Plan',
                amount: 599, // $5.99
                tokens: 2500,
                tier: 'Tier2',
                interval: 'monthly',
                description: '2,500 AI Practice Credits / month',
                paypalPlanId: process.env.PAYPAL_PLAN_EMERGING_PRO || ''
            },
            {
                id: 'pro-annual',
                name: 'Pro Power Plan (Annual)',
                amount: 4788, // $47.88/yr ($3.99/mo)
                tokens: 30000,
                tier: 'Tier2',
                interval: 'annual',
                displayAmount: '3.99',
                description: '30,000 AI Credits / year (Save 33%)',
                paypalPlanId: process.env.PAYPAL_PLAN_EMERGING_PRO_ANNUAL || ''
            }
        ]
    },
    GLOBAL: {
        currency: 'USD',
        currencyCode: 'USD',
        plans: [
            {
                id: 'standard',
                name: 'Global Standard',
                amount: 699, // $6.99
                tokens: 500,
                tier: 'Tier1',
                interval: 'monthly',
                description: '500 AI Practice Credits / month',
                paypalPlanId: process.env.PAYPAL_PLAN_GLOBAL_STANDARD || ''
            },
            {
                id: 'standard-annual',
                name: 'Global Standard (Annual)',
                amount: 4788, // $47.88/yr ($3.99/mo)
                tokens: 6000,
                tier: 'Tier1',
                interval: 'annual',
                displayAmount: '3.99',
                description: '6,000 AI Credits / year (Save 42%)',
                paypalPlanId: process.env.PAYPAL_PLAN_GLOBAL_STANDARD_ANNUAL || ''
            },
            {
                id: 'pro',
                name: 'Global Pro Power',
                amount: 1299, // $12.99
                tokens: 3000,
                tier: 'Tier2',
                interval: 'monthly',
                description: '3,000 AI Practice Credits / month',
                paypalPlanId: process.env.PAYPAL_PLAN_GLOBAL_PRO || ''
            },
            {
                id: 'pro-annual',
                name: 'Global Pro Power (Annual)',
                amount: 9588, // $95.88/yr ($7.99/mo)
                tokens: 36000,
                tier: 'Tier2',
                interval: 'annual',
                displayAmount: '7.99',
                description: '36,000 AI Credits / year (Save 38%)',
                paypalPlanId: process.env.PAYPAL_PLAN_GLOBAL_PRO_ANNUAL || ''
            }
        ]
    },
    APPLE_INDIA: { // Special Tier for India Apple Users
        currency: 'INR',
        currencyCode: 'INR',
        plans: [
            {
                id: 'standard',
                name: 'Standard Plan',
                amount: 59900, // ₹599
                tokens: 500,
                tier: 'Tier1',
                interval: 'monthly',
                description: '500 AI Practice Credits / month',
                razorpayPlanId: process.env.RAZORPAY_PLAN_APPLE_STANDARD || ''
            },
            {
                id: 'pro',
                name: 'Pro Power Plan',
                amount: 129900, // ₹1299
                tokens: 2500,
                tier: 'Tier2',
                interval: 'monthly',
                description: '2,500 AI Practice Credits / month',
                razorpayPlanId: process.env.RAZORPAY_PLAN_APPLE_PRO || ''
            }
        ]
    }
};

export const detectCountry = (ip: string): string => {
    // Localhost handling - Default to IN for development as requested
    // Localhost handling - Default to IN for development as requested
    if (process.env.NODE_ENV !== 'production' && (ip === '::1' || ip === '127.0.0.1' || ip.startsWith('192.168.') || ip.startsWith('10.'))) {
        return 'US';
    }

    const geo = geoip.lookup(ip);
    return geo ? geo.country : 'US';
};

export const getPricingForCountry = (countryCode: string, isApple: boolean = false) => {
    let tier = PRICING_TIERS.GLOBAL;
    let isIndia = countryCode === 'IN';
    let isEmerging = REGIONS.EMERGING_MARKETS.includes(countryCode);

    if (isIndia) {
        tier = isApple ? PRICING_TIERS.APPLE_INDIA : PRICING_TIERS.INDIA;
    } else if (isEmerging) {
        // SEA / Africa -> EMERGING_USD
        tier = PRICING_TIERS.EMERGING_USD;
    }

    // Clone plans deeply to avoid mutation issues
    let plans = tier.plans.map(p => ({ ...p }));

    // Determine Symbol
    // If India -> ₹, Else -> $ (Global & Emerging USD both use USD)
    const symbol = tier.currency === 'INR' ? '₹' : '$';

    const formattedPlans = plans.map(p => {
        let displayAmount = (p.amount / 100).toFixed(2);
        return {
            ...p,
            displayAmount: displayAmount
        };
    });

    return {
        region: isIndia ? 'India' : (isEmerging ? 'Southeast Asia & Africa' : 'Global'),
        code: countryCode,
        currency: tier.currency,
        symbol: symbol,
        plans: formattedPlans
    };
};

export const findPlanConfig = (criteria: { planId?: string, amount?: number, razorpayPlanId?: string, paypalPlanId?: string }) => {
    // Collect all possible variants
    const allVariants = [
        ...PRICING_TIERS.INDIA.plans,
        ...PRICING_TIERS.EMERGING_USD.plans,
        ...PRICING_TIERS.GLOBAL.plans,
        ...PRICING_TIERS.APPLE_INDIA.plans
    ];

    if (criteria.razorpayPlanId) {
        return allVariants.find(p => p.razorpayPlanId === criteria.razorpayPlanId);
    }

    if (criteria.paypalPlanId) {
        return allVariants.find(p => p.paypalPlanId === criteria.paypalPlanId);
    }

    if (criteria.planId) {
        // If amount is provided, match strictly. Else match relaxed (first found).
        if (criteria.amount) {
            return allVariants.find(p => p.id === criteria.planId && p.amount === criteria.amount);
        }
        return allVariants.find(p => p.id === criteria.planId);
    }

    return null;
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

export const createRazorpaySubscription = async (planId: string, userId?: string, startAt?: Date) => {
    try {
        const payload: any = {
            plan_id: planId,
            customer_notify: 1,
            total_count: 120, // 10 years
            quantity: 1,
            notes: {
                source: 'web_app',
                userId: userId // Critical for Webhooks identifying the user
            }
        };

        if (startAt) {
            // Razorpay expects UNIX timestamp in seconds
            // Verify startAt is in the future
            if (startAt.getTime() > Date.now()) {
                payload.start_at = Math.floor(startAt.getTime() / 1000);
                console.log(`Scheduling Subscription for: ${startAt.toISOString()} (${payload.start_at})`);
            }
        }

        const subscription = await razorpay.subscriptions.create(payload);
        return subscription;
    } catch (error) {
        console.error("Razorpay Sub Create Error:", error);
        throw error;
    }
};

export const fetchRazorpaySubscription = async (subscriptionId: string) => {
    try {
        const sub = await razorpay.subscriptions.fetch(subscriptionId);
        return sub;
    } catch (error) {
        console.error("Fetch Sub Error:", error);
        return null;
    }
};

export const cancelRazorpaySubscription = async (subscriptionId: string) => {
    try {
        // Cancel at the end of the current billing cycle
        // @ts-ignore - Types might be missing for cancel on specific instance? No, SDK supports it.
        const result = await razorpay.subscriptions.cancel(subscriptionId, false);
        return result;
    } catch (error: any) {
        // Suppress "Already Cancelled" error
        if (error?.error?.description?.includes('cancelled status')) {
            console.log(`ℹ️ Subscription ${subscriptionId} was already cancelled.`);
            return { status: 'cancelled' };
        }

        console.error("Razorpay Sub Cancel Error:", error);
        throw error;
    }
};

export const verifyRazorpaySignature = (orderId: string, paymentId: string, signature: string) => {
    const text = orderId + "|" + paymentId;
    const generated_signature = crypto
        .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET || '')
        .update(text.toString())
        .digest("hex");

    return generated_signature === signature;
};

export const fetchRazorpayPayment = async (paymentId: string) => {
    try {
        const payment = await razorpay.payments.fetch(paymentId);
        return payment;
    } catch (error) {
        console.error("Fetch Payment Error:", error);
        return null;
    }
};

export const fetchRazorpayInvoice = async (invoiceId: string) => {
    try {
        const invoice = await razorpay.invoices.fetch(invoiceId);
        return invoice;
    } catch (error) {
        console.error("Fetch Invoice Error:", error);
        return null;
    }
};
