import { Router } from 'express';
import { getSpecialites, getMedecins } from '../controllers/reservation.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateQuery } from '../middleware/validate.js';
import {
  reservationSpecialitesQuerySchema,
  reservationMedecinsQuerySchema,
} from '../validators/reservation.validator.js';

const router = Router();

// Patient booking flow: patient role only (every other role -> 403).
router.get(
  '/specialites',
  authenticate,
  authorize('patient'),
  validateQuery(reservationSpecialitesQuerySchema),
  getSpecialites
);
router.get(
  '/medecins',
  authenticate,
  authorize('patient'),
  validateQuery(reservationMedecinsQuerySchema),
  getMedecins
);

export default router;
