import { Router } from 'express';
import {
  create,
  getAll,
  getAEncaisser,
  getResume,
  getOne,
  patchStatut,
} from '../controllers/paiement.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate, validateParams, validateQuery } from '../middleware/validate.js';
import { idParamSchema } from '../validators/common.validator.js';
import {
  createPaiementSchema,
  patchPaiementStatutSchema,
  listPaiementsQuerySchema,
  aEncaisserQuerySchema,
} from '../validators/paiement.validator.js';

const router = Router();

// No DELETE route: payments are corrected via PATCH statut (admin).
router.post(
  '/',
  authenticate,
  authorize('secretaire', 'admin'),
  validate(createPaiementSchema),
  create
);

router.get(
  '/',
  authenticate,
  authorize('secretaire', 'admin'),
  validateQuery(listPaiementsQuerySchema),
  getAll
);

// Must stay ABOVE /:id so "a-encaisser"/"resume" are not parsed as an id.
router.get(
  '/a-encaisser',
  authenticate,
  authorize('secretaire', 'admin'),
  validateQuery(aEncaisserQuerySchema),
  getAEncaisser
);

router.get(
  '/resume',
  authenticate,
  authorize('secretaire', 'admin'),
  getResume
);

router.get(
  '/:id',
  authenticate,
  authorize('admin', 'secretaire', 'medecin', 'patient'),
  validateParams(idParamSchema),
  getOne
);

router.patch(
  '/:id/statut',
  authenticate,
  authorize('admin'),
  validateParams(idParamSchema),
  validate(patchPaiementStatutSchema),
  patchStatut
);

export default router;
