import { Router } from 'express';
import {
  overview,
  revenusMensuels,
  consultationsParMedecin,
  rdvParStatut,
  rdvParJour,
  topSpecialites,
  periode,
  frequentation,
  myStats,
} from '../controllers/stats.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validateQuery } from '../middleware/validate.js';
import {
  statsRangeQuerySchema,
  periodeQuerySchema,
  revenusMensuelsQuerySchema,
  rdvParJourQuerySchema,
} from '../validators/stats.validator.js';

const router = Router();

// Admin-only statistics.
router.get('/overview', authenticate, authorize('admin'), overview);
router.get('/revenus-mensuels', authenticate, authorize('admin'), validateQuery(revenusMensuelsQuerySchema), revenusMensuels);
router.get('/consultations-par-medecin', authenticate, authorize('admin'), validateQuery(statsRangeQuerySchema), consultationsParMedecin);
router.get('/rdv-par-statut', authenticate, authorize('admin'), validateQuery(statsRangeQuerySchema), rdvParStatut);
router.get('/rdv-par-jour', authenticate, authorize('admin'), validateQuery(rdvParJourQuerySchema), rdvParJour);
router.get('/top-specialites', authenticate, authorize('admin'), validateQuery(statsRangeQuerySchema), topSpecialites);
router.get('/periode', authenticate, authorize('admin'), validateQuery(periodeQuerySchema), periode);
router.get('/frequentation', authenticate, authorize('admin'), validateQuery(periodeQuerySchema), frequentation);

// Lighter stats for the logged-in doctor only.
router.get('/medecin', authenticate, authorize('medecin'), myStats);

export default router;
