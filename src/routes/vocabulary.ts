import express from 'express';
import { getVocabulary, getDueReviews, submitReview } from '../controllers/vocabularyController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', requireAuth, getVocabulary);
router.get('/review', requireAuth, getDueReviews);
router.post('/review', requireAuth, submitReview);

export default router;
