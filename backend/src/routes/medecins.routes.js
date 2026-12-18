import { Router } from 'express';
import {
  getAllMedecins,
  getOneMedecin,
  create,
  update,
  setActif,
  updateMyProfile,
  getHoraires,
  putHoraires,
} from '../controllers/medecin.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate, validateParams, validateQuery } from '../middleware/validate.js';
import { idParamSchema, actifBodySchema } from '../validators/common.validator.js';
import {
  listMedecinsQuerySchema,
  createMedecinSchema,
  updateMedecinSchema,
  updateMedecinProfileSchema,
  horairesSchema,
} from '../validators/medecin.validator.js';
import { getCreneaux } from '../controllers/rendezVous.controller.js';
import { creneauxQuerySchema } from '../validators/rendezVous.validator.js';

const router = Router();

router.get('/', authenticate, validateQuery(listMedecinsQuerySchema), getAllMedecins);

// IMPORTANT: /me/profile must be registered before /:id routes,
// otherwise Express would treat "me" as an id.
router.put('/me/profile', authenticate, authorize('medecin'), validate(updateMedecinProfileSchema), updateMyProfile);

router.get('/:id', authenticate, validateParams(idParamSchema), getOneMedecin);
router.post('/', authenticate, authorize('admin'), validate(createMedecinSchema), create);
router.put('/:id', authenticate, authorize('admin'), validateParams(idParamSchema), validate(updateMedecinSchema), update);
router.patch('/:id/actif', authenticate, authorize('admin'), validateParams(idParamSchema), validate(actifBodySchema), setActif);

router.get('/:id/horaires', authenticate, validateParams(idParamSchema), getHoraires);
router.get('/:id/creneaux', authenticate, validateParams(idParamSchema), validateQuery(creneauxQuerySchema), getCreneaux);
router.put(
  '/:id/horaires',
  authenticate,
  authorize('admin', 'medecin'),
  validateParams(idParamSchema),
  validate(horairesSchema),
  putHoraires
);

export default router;
