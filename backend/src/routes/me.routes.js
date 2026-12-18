import { Router } from 'express';
import { getMyDossier, getMyAccueil, updateMyProfile } from '../controllers/patient.controller.js';
import { getMyPaiements } from '../controllers/paiement.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate, validateQuery } from '../middleware/validate.js';
import { accueilQuerySchema, updateMyPatientProfileSchema } from '../validators/patient.validator.js';
import { listPaiementsQuerySchema } from '../validators/paiement.validator.js';

const router = Router();

// Patient self-service: the target patient always comes from the token
// (req.user.patient_id), never from a client-supplied id.
router.get('/dossier', authenticate, authorize('patient'), getMyDossier);
router.get('/accueil', authenticate, authorize('patient'), validateQuery(accueilQuerySchema), getMyAccueil);
router.get(
  '/paiements',
  authenticate,
  authorize('patient'),
  validateQuery(listPaiementsQuerySchema),
  getMyPaiements
);
router.put(
  '/profile',
  authenticate,
  authorize('patient'),
  validate(updateMyPatientProfileSchema),
  updateMyProfile
);

export default router;
