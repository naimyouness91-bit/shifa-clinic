import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import {
  listMedecins,
  getMedecinDetail,
  createMedecin,
  updateMedecin,
  setMedecinActif,
  updateOwnProfile,
} from '../services/medecin.service.js';
import { listHoraires, replaceHoraires } from '../services/horaire.service.js';

export const getAllMedecins = asyncHandler(async (req, res) => {
  const result = await listMedecins(req.validatedQuery, req.user.role);
  const data = Array.isArray(result)
    ? { medecins: result, total: result.length }
    : result;
  return sendSuccess(res, {
    data,
    message: 'Liste des médecins récupérée.',
  });
});

export const getOneMedecin = asyncHandler(async (req, res) => {
  const medecin = await getMedecinDetail(req.params.id, req.user.role);
  return sendSuccess(res, {
    data: { medecin },
    message: 'Médecin récupéré avec succès.',
  });
});

export const create = asyncHandler(async (req, res) => {
  const medecin = await createMedecin(req.body);
  return sendSuccess(res, {
    statusCode: 201,
    data: { medecin },
    message: 'Médecin créé avec succès.',
  });
});

export const update = asyncHandler(async (req, res) => {
  const medecin = await updateMedecin(req.params.id, req.body);
  return sendSuccess(res, {
    data: { medecin },
    message: 'Médecin mis à jour avec succès.',
  });
});

export const setActif = asyncHandler(async (req, res) => {
  const medecin = await setMedecinActif(req.params.id, req.body.actif);
  return sendSuccess(res, {
    data: { medecin },
    message: req.body.actif ? 'Médecin activé avec succès.' : 'Médecin désactivé avec succès.',
  });
});

// PUT /api/medecins/me/profile - medecin role only (route-level authorize),
// updates only their own bio + telephone.
export const updateMyProfile = asyncHandler(async (req, res) => {
  if (!req.user.medecin_id) {
    throw new ApiError(404, 'Profil médecin introuvable.');
  }
  const medecin = await updateOwnProfile(req.user.medecin_id, req.body);
  return sendSuccess(res, {
    data: { medecin },
    message: 'Profil mis à jour avec succès.',
  });
});

// --- Horaires ---------------------------------------------------------------

export const getHoraires = asyncHandler(async (req, res) => {
  const horaires = await listHoraires(req.params.id);
  return sendSuccess(res, {
    data: { medecin_id: req.params.id, horaires },
    message: 'Horaires récupérés avec succès.',
  });
});

// Admin, or the medecin concerned. authorize('admin', 'medecin') runs
// first; ownership is enforced here for medecin callers.
export const putHoraires = asyncHandler(async (req, res) => {
  if (req.user.role === 'medecin' && req.user.medecin_id !== req.params.id) {
    throw new ApiError(403, 'Vous ne pouvez modifier que vos propres horaires.');
  }
  const horaires = await replaceHoraires(req.params.id, req.body.horaires);
  return sendSuccess(res, {
    data: { medecin_id: req.params.id, horaires },
    message: 'Horaires mis à jour avec succès.',
  });
});
