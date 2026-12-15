/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import { Router } from 'express';
import { chatWithAI, getChatHistory, getConversations, deleteChat } from '../controllers/chatController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

// Protect chat route with Clerk middleware
router.post('/', requireAuth, chatWithAI);
// #swagger.tags = ['Chat']
router.get('/history', requireAuth, getChatHistory);
// #swagger.tags = ['Chat']
router.get('/', requireAuth, getConversations); // New route to list chats
// #swagger.tags = ['Chat']
router.delete('/', requireAuth, deleteChat); // Delete a conversation

export default router;
