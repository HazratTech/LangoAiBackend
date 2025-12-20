import { Router } from 'express';
import { getPricing, createOrder, verifyPayment, cancelSubscription, cancelQueuedSubscription, getKey, getPaymentHistory } from '../controllers/paymentController.js';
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

export default router;
