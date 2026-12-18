import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import {
  createPaiement,
  getPaiementDetail,
  listPaiements,
  patchPaiementStatut,
  getConsultationSolde,
  listAEncaisser,
  getPaiementsResume,
} from '../services/paiement.service.js';

function viewerOf(req) {
  return {
    role: req.user.role,
    userId: req.user.id,
    patientId: req.user.patient_id,
    medecinId: req.user.medecin_id,
  };
}

export const create = asyncHandler(async (req, res) => {
  const paiement = await createPaiement(req.body, viewerOf(req));
  return sendSuccess(res, {
    statusCode: 201,
    data: { paiement },
    message: 'Paiement enregistré avec succès.',
  });
});

export const getAll = asyncHandler(async (req, res) => {
  const result = await listPaiements(req.validatedQuery, viewerOf(req));
  return sendSuccess(res, {
    data: result,
    message: 'Liste des paiements récupérée.',
  });
});

// GET /api/paiements/a-encaisser (secretaire/admin) — non-medical fields only.
export const getAEncaisser = asyncHandler(async (req, res) => {
  const result = await listAEncaisser(req.validatedQuery);
  return sendSuccess(res, {
    data: result,
    message: 'Consultations avec solde restant récupérées.',
  });
});

// GET /api/paiements/resume (secretaire/admin) — KPI source of truth.
export const getResume = asyncHandler(async (req, res) => {
  const resume = await getPaiementsResume();
  return sendSuccess(res, {
    data: resume,
    message: 'Résumé des paiements récupéré.',
  });
});

export const getOne = asyncHandler(async (req, res) => {
  const paiement = await getPaiementDetail(req.params.id, viewerOf(req));
  return sendSuccess(res, {
    data: { paiement },
    message: 'Paiement récupéré avec succès.',
  });
});

export const patchStatut = asyncHandler(async (req, res) => {
  const paiement = await patchPaiementStatut(req.params.id, req.body.statut, viewerOf(req));
  return sendSuccess(res, {
    data: { paiement },
    message: 'Statut du paiement mis à jour avec succès.',
  });
});

// GET /api/consultations/:id/solde
export const getSolde = asyncHandler(async (req, res) => {
  const solde = await getConsultationSolde(req.params.id, viewerOf(req));
  return sendSuccess(res, {
    data: solde,
    message: 'Solde de la consultation récupéré.',
  });
});

// GET /api/me/paiements (patient only - route level)
export const getMyPaiements = asyncHandler(async (req, res) => {
  if (!req.user.patient_id) {
    throw new ApiError(404, 'Aucun dossier patient lié à ce compte.');
  }
  const result = await listPaiements(req.validatedQuery ?? {}, viewerOf(req));
  return sendSuccess(res, {
    data: result,
    message: 'Mes paiements récupérés avec succès.',
  });
});
