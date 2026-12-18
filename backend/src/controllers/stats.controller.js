import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import {
  getOverview,
  getRevenusMensuels,
  getConsultationsParMedecin,
  getRdvParStatut,
  getRdvParJour,
  getTopSpecialites,
  getPeriode,
  getFrequentation,
  getMedecinStats,
} from '../services/stats.service.js';

export const overview = asyncHandler(async (req, res) => {
  const stats = await getOverview();
  return sendSuccess(res, { data: stats, message: 'Statistiques récupérées avec succès.' });
});

export const revenusMensuels = asyncHandler(async (req, res) => {
  const result = await getRevenusMensuels(req.validatedQuery.mois);
  return sendSuccess(res, { data: result, message: 'Revenus mensuels récupérés avec succès.' });
});

export const consultationsParMedecin = asyncHandler(async (req, res) => {
  const result = await getConsultationsParMedecin(req.validatedQuery);
  return sendSuccess(res, { data: result, message: 'Consultations par médecin récupérées avec succès.' });
});

export const rdvParStatut = asyncHandler(async (req, res) => {
  const result = await getRdvParStatut(req.validatedQuery);
  return sendSuccess(res, { data: result, message: 'Rendez-vous par statut récupérés avec succès.' });
});

export const rdvParJour = asyncHandler(async (req, res) => {
  const result = await getRdvParJour(req.validatedQuery.jours);
  return sendSuccess(res, { data: result, message: 'Rendez-vous par jour récupérés avec succès.' });
});

export const topSpecialites = asyncHandler(async (req, res) => {
  const result = await getTopSpecialites(req.validatedQuery ?? {});
  return sendSuccess(res, { data: result, message: 'Top des spécialités récupéré avec succès.' });
});

export const periode = asyncHandler(async (req, res) => {
  const result = await getPeriode(req.validatedQuery);
  return sendSuccess(res, { data: result, message: 'Statistiques de la période récupérées avec succès.' });
});

export const frequentation = asyncHandler(async (req, res) => {
  const result = await getFrequentation(req.validatedQuery);
  return sendSuccess(res, { data: result, message: 'Fréquentation récupérée avec succès.' });
});

// GET /api/stats/medecin (medecin only - route level)
export const myStats = asyncHandler(async (req, res) => {
  if (!req.user.medecin_id) {
    throw new ApiError(404, 'Profil médecin introuvable.');
  }
  const stats = await getMedecinStats(req.user.medecin_id);
  return sendSuccess(res, { data: stats, message: 'Mes statistiques récupérées avec succès.' });
});
