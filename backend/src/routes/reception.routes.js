import { Router } from 'express';
import { getResume } from '../controllers/reception.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateQuery } from '../middleware/validate.js';
import { receptionResumeQuerySchema } from '../validators/reception.validator.js';

const router = Router();

// Reception desk cockpit: secretaire and admin only (medecin/patient -> 403).
router.get(
  '/resume',
  authenticate,
  authorize('secretaire', 'admin'),
  validateQuery(receptionResumeQuerySchema),
  getResume
);

export default router;
