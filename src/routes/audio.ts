import express from 'express';
import { generateSpeech } from '../controllers/audioController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// Apply Auth Middleware 
router.post('/speak', requireAuth, generateSpeech);

export default router;
