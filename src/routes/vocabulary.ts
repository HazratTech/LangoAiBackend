import express from 'express';
import { getVocabulary } from '../controllers/vocabularyController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', requireAuth, getVocabulary);

export default router;
