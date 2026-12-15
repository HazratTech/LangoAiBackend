/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import express from 'express';
import { getVocabulary, getDueReviews, submitReview } from '../controllers/vocabularyController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', requireAuth, getVocabulary);
router.get('/review', requireAuth, getDueReviews);
router.post('/review', requireAuth, submitReview);

export default router;
