import { Router } from 'express';
import {
  create,
  getAll,
  getToday,
  getAgenda,
  getCompteursHandler,
  getOne,
  patchStatut,
  reporter,
} from '../controllers/rendezVous.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate, validateParams, validateQuery } from '../middleware/validate.js';
import { idParamSchema } from '../validators/common.validator.js';
import {
  createRendezVousSchema,
  listRendezVousQuerySchema,
  agendaQuerySchema,
  statutSchema,
  reporterSchema,
} from '../validators/rendezVous.validator.js';

const router = Router();

// IMPORTANT: /aujourdhui, /compteurs and /agenda must be registered before /:id.
router.get('/aujourdhui', authenticate, authorize('medecin', 'secretaire', 'admin'), getToday);
router.get('/compteurs', authenticate, authorize('admin', 'secretaire', 'medecin', 'patient'), getCompteursHandler);
router.get('/agenda', authenticate, authorize('admin', 'secretaire'), validateQuery(agendaQuerySchema), getAgenda);

router.post(
  '/',
  authenticate,
  authorize('patient', 'secretaire', 'admin'),
  validate(createRendezVousSchema),
  create
);

router.get('/', authenticate, validateQuery(listRendezVousQuerySchema), getAll);

router.get('/:id', authenticate, validateParams(idParamSchema), getOne);

router.patch(
  '/:id/statut',
  authenticate,
  validateParams(idParamSchema),
  validate(statutSchema),
  patchStatut
);

router.put(
  '/:id/reporter',
  authenticate,
  authorize('secretaire', 'admin', 'patient'),
  validateParams(idParamSchema),
  validate(reporterSchema),
  reporter
);

export default router;
