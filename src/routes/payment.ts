/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { Router } from 'express';
import { getPricing, createOrder, verifyPayment, cancelSubscription, cancelQueuedSubscription, getKey, getPaymentHistory, createPayPalSubscription, verifyPayPalSubscriptionEndpoint } from '../controllers/paymentController.js';
import { handleRazorpayWebhook } from '../controllers/webhookController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/pricing', getPricing); // Public
router.get('/key', getKey); // Public for client fallback
router.post('/webhook', handleRazorpayWebhook); // PUBLIC: Called by Razorpay

router.post('/create-order', requireAuth, createOrder);
router.post('/verify', requireAuth, verifyPayment);
router.post('/cancel', requireAuth, cancelSubscription);
router.post('/cancel-queued', requireAuth, cancelQueuedSubscription);
router.get('/history', requireAuth, getPaymentHistory);

router.post('/create-paypal-sub', requireAuth, createPayPalSubscription);
router.post('/verify-paypal-sub', requireAuth, verifyPayPalSubscriptionEndpoint);

// PayPal Webhook (Public, called by PayPal)
import { handlePayPalWebhook } from '../controllers/webhookController.js';
router.post('/webhook/paypal', handlePayPalWebhook);

export default router;
