import express from 'express';
import { getCharacterDetails, getAlphabetList } from '../controllers/alphabetController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.post('/details', requireAuth, getCharacterDetails);
router.post('/list', requireAuth, getAlphabetList);

export default router;
