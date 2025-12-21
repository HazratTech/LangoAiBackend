import express from 'express';
import { getCharacterDetails, getAlphabetList, completeCharacter } from '../controllers/alphabetController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.post('/details', requireAuth, getCharacterDetails);
router.post('/list', requireAuth, getAlphabetList);
router.post('/complete', requireAuth, completeCharacter);

export default router;
