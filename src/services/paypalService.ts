/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import fetch from 'node-fetch';
import { PRICING_TIERS } from './paymentService.js';

// Configuration
const REQUIRED_ENV_VARS = ['PAYPAL_CLIENT_ID', 'PAYPAL_CLIENT_SECRET'];
const PAYPAL_API_BASE = (process.env.PAYPAL_MODE === 'live' || process.env.NODE_ENV === 'production')
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';

// Helper to get Access Token
async function getAccessToken() {
    const clientId = process.env.PAYPAL_CLIENT_ID;
    const clientSecret = process.env.PAYPAL_CLIENT_SECRET;

    if (!clientId || !clientSecret) {
        throw new Error("Missing PayPal Credentials");
    }

    const auth = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');

    try {
        const response = await fetch(`${PAYPAL_API_BASE}/v1/oauth2/token`, {
            method: 'POST',
            body: 'grant_type=client_credentials',
            headers: {
                'Authorization': `Basic ${auth}`,
                'Content-Type': 'application/x-www-form-urlencoded'
            }
        });

        const data: any = await response.json();

        if (!response.ok) {
            console.error("PayPal Auth Failed:", data);
            throw new Error(data.error_description || "PayPal Auth Failed");
        }

        return data.access_token;
    } catch (e) {
        console.error("PayPal Token Error:", e);
        throw e;
    }
}

// 1. Create Product (Executed once or checked)
export async function ensurePayPalProduct() {
    const token = await getAccessToken();
    const productId = 'LANGOS_AI_MEMBERSHIP'; // Unique ID we desire

    // Check if exists
    try {
        const check = await fetch(`${PAYPAL_API_BASE}/v1/catalogs/products/${productId}`, {
            headers: { 'Authorization': `Bearer ${token}` }
        });
        if (check.ok) return productId;
    } catch (e) { }

    const appUrl = (process.env.APP_URL || process.env.CLIENT_URL || 'http://localhost:3000').replace(/\/$/, '');

    // Create
    console.log("Creating PayPal Product...");
    const response = await fetch(`${PAYPAL_API_BASE}/v1/catalogs/products`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json',
            'PayPal-Request-Id': `PROD_${Date.now()}`
        },
        body: JSON.stringify({
            id: productId,
            name: "Langos AI Membership",
            description: "Premium access to AI Language Learning",
            type: "SERVICE",
            category: "SOFTWARE",
            image_url: `${appUrl}/logo.png`,
            home_url: appUrl
        })
    });

    const data: any = await response.json();
    return data.id;
}

// 2. Ensure Plans Exist (Idempotent-ish)
export async function ensurePayPalPlans() {
    const token = await getAccessToken();
    const productId = await ensurePayPalProduct();

    const tiersToProcess = [
        { prefix: 'GLOBAL', plans: PRICING_TIERS.GLOBAL.plans },
        { prefix: 'EMERGING_USD', plans: PRICING_TIERS.EMERGING_USD.plans }
    ];

    const createdPlans: Record<string, string> = {}; // { 'GLOBAL_standard': 'P-XXX' }

    for (const group of tiersToProcess) {
        for (const plan of group.plans) {
            const planKey = `${group.prefix}_${plan.id}`;

            // 1. If ID exists in Config/Env, use it and skip creation
            if (plan.paypalPlanId && !plan.paypalPlanId.includes('PLACEHOLDER')) {
                createdPlans[planKey] = plan.paypalPlanId;
                continue;
            }

            // 2. Create Plan
            console.log(`Creating PayPal Plan: ${plan.name} (${group.prefix})...`);

            const payload = {
                product_id: productId,
                name: `${plan.name} [${group.prefix}]`, // Add Prefix for Dash clarity
                description: plan.description,
                status: "ACTIVE",
                billing_cycles: [
                    {
                        frequency: { interval_unit: "MONTH", interval_count: 1 },
                        tenure_type: "REGULAR",
                        sequence: 1,
                        total_cycles: 0, // Infinite
                        pricing_scheme: {
                            fixed_price: {
                                value: (plan.amount / 100).toFixed(2),
                                currency_code: "USD"
                            }
                        }
                    }
                ],
                payment_preferences: {
                    auto_bill_outstanding: true,
                    setup_fee: { value: "0", currency_code: "USD" },
                    setup_fee_failure_action: "CANCEL",
                    payment_failure_threshold: 3
                },
                taxes: { percentage: "0", inclusive: false }
            };

            try {
                const response = await fetch(`${PAYPAL_API_BASE}/v1/billing/plans`, {
                    method: 'POST',
                    headers: {
                        'Authorization': `Bearer ${token}`,
                        'Content-Type': 'application/json',
                        'PayPal-Request-Id': `PLAN_${planKey}_${Date.now()}`
                    },
                    body: JSON.stringify(payload)
                });

                const data: any = await response.json();
                if (data.id) {
                    console.log(`✅ PayPal Plan Created: ${planKey} -> ${data.id}`);
                    createdPlans[planKey] = data.id;
                } else {
                    console.error(`❌ Failed to create plan ${planKey}:`, JSON.stringify(data, null, 2));
                }
            } catch (err) {
                console.error(`❌ Network error creating plan ${planKey}:`, err);
            }
        }
    }

    return createdPlans;
}

// 3. Verify Subscription
export async function verifyPayPalSubscription(subscriptionId: string) {
    const token = await getAccessToken();

    const response = await fetch(`${PAYPAL_API_BASE}/v1/billing/subscriptions/${subscriptionId}`, {
        method: 'GET',
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
        }
    });

    if (!response.ok) return null;
    return await response.json();
}

// 4. Cancel Subscription
export async function cancelPayPalSubscription(subscriptionId: string) {
    const token = await getAccessToken();

    console.log(`🔌 Cancelling PayPal Subscription: ${subscriptionId}`);

    const response = await fetch(`${PAYPAL_API_BASE}/v1/billing/subscriptions/${subscriptionId}/cancel`, {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${token}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({ reason: "Upgrading/Switching Plan" })
    });

    if (!response.ok) {
        const err = await response.text();
        console.error("Failed to cancel PayPal sub:", err);
        // We don't throw here to avoid blocking the new subscription flow, but we verify active status in controller
    }
    return response.ok;
}
