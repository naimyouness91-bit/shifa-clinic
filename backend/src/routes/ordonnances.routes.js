import { Router } from 'express';
import {
  getAllOrdonnances,
  getOrdonnance,
  updateOrdonnanceById,
  downloadOrdonnancePdf,
} from '../controllers/consultation.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate, validateParams, validateQuery } from '../middleware/validate.js';
import { idParamSchema } from '../validators/common.validator.js';
import {
  listOrdonnancesQuerySchema,
  updateOrdonnanceSchema,
} from '../validators/consultation.validator.js';

const router = Router();

// Secretaire excluded everywhere (medical data -> 403).
router.get(
  '/',
  authenticate,
  authorize('admin', 'medecin', 'patient'),
  validateQuery(listOrdonnancesQuerySchema),
  getAllOrdonnances
);

router.get(
  '/:id/pdf',
  authenticate,
  authorize('admin', 'medecin', 'patient'),
  validateParams(idParamSchema),
  downloadOrdonnancePdf
);

router.get(
  '/:id',
  authenticate,
  authorize('admin', 'medecin', 'patient'),
  validateParams(idParamSchema),
  getOrdonnance
);

router.put(
  '/:id',
  authenticate,
  authorize('medecin'),
  validateParams(idParamSchema),
  validate(updateOrdonnanceSchema),
  updateOrdonnanceById
);

export default router;
