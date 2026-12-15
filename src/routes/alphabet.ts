/**
 * SPDX-License-Identifier: LicenseRef-Langos-Attribution-NonCommercial-1.0
 * Copyright (c) 2025-2026 Hazrat Ummar Shaikh. All Rights Reserved.
 * Non-commercial / educational use requires visible attribution.
 * Production or commercial use requires a purchased license (see LICENSE).
 */

import express from 'express';
import { getCharacterDetails, getAlphabetList, completeCharacter } from '../controllers/alphabetController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.post('/details', requireAuth, getCharacterDetails);
router.post('/list', requireAuth, getAlphabetList);
router.post('/complete', requireAuth, completeCharacter);

export default router;
