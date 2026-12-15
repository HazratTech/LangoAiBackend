/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import express from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth.js';
import { transcribeAudio } from '../controllers/voiceController.js';

const router = express.Router();
// Multer for temp file handling
const upload = multer({ dest: 'uploads/' });

// Backup route to bypass zombie caching
router.post('/transcribe-v2', requireAuth, upload.single('audio'), transcribeAudio);
router.post('/transcribe', requireAuth, upload.single('audio'), transcribeAudio);

export default router;
