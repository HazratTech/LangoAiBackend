import { Router } from 'express';
import { chatWithAI, getChatHistory, getConversations, deleteChat } from '../controllers/chatController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// Protect chat route with Clerk middleware
router.post('/', requireAuth, chatWithAI);
router.get('/history', requireAuth, getChatHistory);
router.get('/', requireAuth, getConversations); // New route to list chats
router.delete('/', requireAuth, deleteChat); // Delete a conversation

export default router;
