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
    EMERGING: { // SE Asia & Africa (~$1.80 & ~$6.00)
        currency: 'INR',
        currencyCode: 'INR',
        plans: [
            {
                id: 'standard',
                name: 'Standard Plan',
                amount: 14900,
                tokens: 300,
                tier: 'Tier1',
                description: '300 AI Interactions',
                razorpayPlanId: process.env.RAZORPAY_PLAN_EMERGING_STANDARD
            },
            {
                id: 'pro',
                name: 'Pro Power Plan',
                amount: 49900,
                tokens: 1500,
                tier: 'Tier2',
                description: '1,500 AI Interactions',
                razorpayPlanId: process.env.RAZORPAY_PLAN_EMERGING_PRO
            },
        ]
    },
    GLOBAL: {
        currency: 'INR',
        currencyCode: 'INR',
        plans: [
            {
                id: 'standard',
                name: 'Global Standard',
                amount: 59900,
                tokens: 300,
                tier: 'Tier1',
                description: '300 AI Interactions',
                razorpayPlanId: process.env.RAZORPAY_PLAN_GLOBAL_STANDARD
            },
            {
                id: 'pro',
                name: 'Pro Power Plan',
                amount: 129900,
                tokens: 1500,
                tier: 'Tier2',
                description: '1,500 AI Interactions',
                razorpayPlanId: process.env.RAZORPAY_PLAN_GLOBAL_PRO
            },
        ]
    }
};

export const detectCountry = (ip: string): string => {
    // Localhost handling - Default to IN for development as requested
    if (ip === '::1' || ip === '127.0.0.1' || ip.startsWith('192.168.') || ip.startsWith('10.')) return 'IN';

    const geo = geoip.lookup(ip);
    return geo ? geo.country : 'US';
};

export const getPricingForCountry = (countryCode: string, isApple: boolean = false) => {
    let tier = PRICING_TIERS.GLOBAL;
    let isEmerging = false;

    if (REGIONS.EMERGING_MARKETS.includes(countryCode)) {
        tier = PRICING_TIERS.EMERGING;
        isEmerging = true;
    }

    // Clone plans deeply to avoid mutation issues
    let plans = tier.plans.map(p => ({ ...p }));

    // OS-based Pricing: Apple Users in Emerging Markets pay Global Rate (Automatic now)
    if (isEmerging && isApple) {
        // Force switch to GLOBAL Tier properties
        tier = PRICING_TIERS.GLOBAL;
        plans = tier.plans.map(p => ({ ...p }));
        // No need to manually map amounts, Global Tier is already 599/1299 INR
    }

    // Display Logic: Convert to USD for Global, Keep INR for Emerging
    // Fixed Exchange Rate Assumption: 1 USD = 83.5 INR
    const EXCHANGE_RATE = 83.5;
    const symbol = isEmerging ? '₹' : '$';

    const formattedPlans = plans.map(p => {
        let displayAmount = (p.amount / 100).toFixed(2); // Default INR

        if (!isEmerging) {
            // Convert INR to USD for Global Display
            const valInInr = p.amount / 100;
            const valInUsd = valInInr / EXCHANGE_RATE;
            displayAmount = valInUsd.toFixed(2);
        }

        return {
            ...p,
            displayAmount: displayAmount
        };
    });

    return {
        region: isEmerging ? 'Southeast Asia & Africa' : 'Global',
        code: countryCode,
        currency: tier.currency,
        symbol: symbol,
        plans: formattedPlans
    };
};

// Helper: Find Plan Config by ID + Amount (for Checkout) or RazorpayID (for Webhook)
export const findPlanConfig = (criteria: { planId?: string, amount?: number, razorpayPlanId?: string }) => {
    // Collect all possible variants
    const allVariants = [
        ...PRICING_TIERS.EMERGING.plans,
        ...PRICING_TIERS.GLOBAL.plans
    ];

    if (criteria.razorpayPlanId) {
        return allVariants.find(p => p.razorpayPlanId === criteria.razorpayPlanId);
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
    } catch (error) {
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

    console.log("Verify Sig Debug:");
    console.log("OrderId:", orderId);
    console.log("PaymentId:", paymentId);
    console.log("Secret (Len):", (process.env.RAZORPAY_KEY_SECRET || '').length);
    console.log("Generated:", generated_signature);
    console.log("Received :", signature);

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
