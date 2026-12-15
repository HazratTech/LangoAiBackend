/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

// Router Validation Check
import { Router } from 'express';
import { generateLesson, getLessons, getLesson, deleteLesson, completeLesson } from '../controllers/lessonController.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

router.post('/generate', requireAuth, generateLesson);
router.post('/:id/complete', requireAuth, completeLesson);
router.get('/', requireAuth, getLessons);
router.get('/:id', requireAuth, getLesson);
router.delete('/:id', requireAuth, deleteLesson);

export default router;
