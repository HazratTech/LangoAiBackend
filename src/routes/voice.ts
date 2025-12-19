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
