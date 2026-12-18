import { Router } from 'express';
import {
  create,
  getOne,
  update,
  getAll,
  createOrdonnanceForConsultation,
} from '../controllers/consultation.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate, validateParams, validateQuery } from '../middleware/validate.js';
import { idParamSchema } from '../validators/common.validator.js';
import {
  createConsultationSchema,
  updateConsultationSchema,
  listConsultationsQuerySchema,
  createOrdonnanceSchema,
} from '../validators/consultation.validator.js';
import { getSolde } from '../controllers/paiement.controller.js';

const router = Router();

// Secretaire is excluded from every consultation route (medical data -> 403).
router.post(
  '/',
  authenticate,
  authorize('medecin'),
  validate(createConsultationSchema),
  create
);

router.get(
  '/',
  authenticate,
  authorize('admin', 'medecin', 'patient'),
  validateQuery(listConsultationsQuerySchema),
  getAll
);

router.get(
  '/:id',
  authenticate,
  authorize('admin', 'medecin', 'patient'),
  validateParams(idParamSchema),
  getOne
);

router.put(
  '/:id',
  authenticate,
  authorize('medecin'),
  validateParams(idParamSchema),
  validate(updateConsultationSchema),
  update
);

router.get(
  '/:id/solde',
  authenticate,
  authorize('secretaire', 'admin', 'medecin', 'patient'),
  validateParams(idParamSchema),
  getSolde
);

router.post(
  '/:id/ordonnance',
  authenticate,
  authorize('medecin'),
  validateParams(idParamSchema),
  validate(createOrdonnanceSchema),
  createOrdonnanceForConsultation
);

export default router;
