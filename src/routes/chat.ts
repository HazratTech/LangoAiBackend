import { Router } from 'express';
import { chatWithAI, getChatHistory, getConversations } from '../controllers/chatController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// Protect chat route with Clerk middleware
router.post('/', requireAuth, chatWithAI);
router.get('/history', requireAuth, getChatHistory);
router.get('/', requireAuth, getConversations); // New route to list chats

export default router;
