/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import express from 'express';
import { generateSpeech } from '../controllers/audioController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

// Apply Auth Middleware 
router.post('/speak', requireAuth, generateSpeech);

export default router;
