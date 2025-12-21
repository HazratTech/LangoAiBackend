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
