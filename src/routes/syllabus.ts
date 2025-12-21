import express from 'express';
import { getSyllabus } from '../controllers/syllabusController.js';
import { requireAuth } from '../middleware/auth.js';

const router = express.Router();

router.get('/', requireAuth, getSyllabus);

export default router;
