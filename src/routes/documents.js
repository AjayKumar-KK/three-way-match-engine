import { Router } from 'express';
import { upload } from '../middleware/upload.js';
import { uploadDocument, getDocument } from '../controllers/documentController.js';

const router = Router();

router.post('/upload', upload.single('file'), uploadDocument);
router.get('/:id', getDocument);

export default router;
