import { Router } from 'express';
import { getMatch } from '../controllers/matchController.js';

const router = Router();

router.get('/:poNumber', getMatch);

export default router;
