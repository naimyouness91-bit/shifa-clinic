import { Router } from 'express';
import {
  getAllPatients,
  create,
  getOnePatient,
  update,
  lierCompte,
} from '../controllers/patient.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate, validateParams, validateQuery } from '../middleware/validate.js';
import { idParamSchema } from '../validators/common.validator.js';
import {
  listPatientsQuerySchema,
  createPatientSchema,
  updatePatientSchema,
  lierCompteSchema,
} from '../validators/patient.validator.js';

const router = Router();

// NOTE: no DELETE route on purpose (no hard delete, no schema change).
// Role patient is excluded from every /api/patients route below:
// patients only access their own data via /api/me/*.
router.get(
  '/',
  authenticate,
  authorize('admin', 'secretaire', 'medecin'),
  validateQuery(listPatientsQuerySchema),
  getAllPatients
);

router.post(
  '/',
  authenticate,
  authorize('admin', 'secretaire'),
  validate(createPatientSchema),
  create
);

router.get(
  '/:id',
  authenticate,
  authorize('admin', 'secretaire', 'medecin'),
  validateParams(idParamSchema),
  getOnePatient
);

router.put(
  '/:id',
  authenticate,
  authorize('admin', 'secretaire', 'medecin'),
  validateParams(idParamSchema),
  validate(updatePatientSchema),
  update
);

router.patch(
  '/:id/lier-compte',
  authenticate,
  authorize('admin'),
  validateParams(idParamSchema),
  validate(lierCompteSchema),
  lierCompte
);

export default router;
