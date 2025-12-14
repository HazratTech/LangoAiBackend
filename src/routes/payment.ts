import { Router } from 'express';
import { getPricing, createOrder, verifyPayment, cancelSubscription, getKey } from '../controllers/paymentController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.get('/pricing', getPricing); // Public or Auth? Maybe public to show pricing before login, but usually needs IP. Public is fine.
router.get('/key', getKey); // Public for client fallback
router.post('/create-order', requireAuth, createOrder);
router.post('/verify', requireAuth, verifyPayment);
router.post('/cancel', requireAuth, cancelSubscription);

export default router;
