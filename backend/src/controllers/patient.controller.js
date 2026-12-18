import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import {
  listPatients,
  createPatient,
  getPatientDetail,
  updatePatient,
  linkAccountToPatient,
  getPatientDossier,
  getPatientAccueil,
  updateOwnPatientProfile,
} from '../services/patient.service.js';

export const getAllPatients = asyncHandler(async (req, res) => {
  const result = await listPatients(req.validatedQuery);
  return sendSuccess(res, {
    data: result,
    message: 'Liste des patients récupérée.',
  });
});

export const create = asyncHandler(async (req, res) => {
  const patient = await createPatient(req.body);
  return sendSuccess(res, {
    statusCode: 201,
    data: { patient },
    message: 'Patient créé avec succès.',
  });
});

export const getOnePatient = asyncHandler(async (req, res) => {
  const detail = await getPatientDetail(req.params.id, req.user.role);
  return sendSuccess(res, {
    data: detail,
    message: 'Patient récupéré avec succès.',
  });
});

export const update = asyncHandler(async (req, res) => {
  const patient = await updatePatient(req.params.id, req.body, req.user.role);
  return sendSuccess(res, {
    data: { patient },
    message: 'Patient mis à jour avec succès.',
  });
});

export const lierCompte = asyncHandler(async (req, res) => {
  const patient = await linkAccountToPatient(req.params.id, req.body.user_id);
  return sendSuccess(res, {
    data: { patient },
    message: 'Compte lié au patient avec succès.',
  });
});

// --- Patient self-service (role patient only, enforced by the routes) ---

function requireOwnPatientId(req) {
  if (!req.user.patient_id) {
    throw new ApiError(404, 'Aucun dossier patient lié à ce compte.');
  }
  return req.user.patient_id;
}

export const getMyDossier = asyncHandler(async (req, res) => {
  const dossier = await getPatientDossier(requireOwnPatientId(req));
  return sendSuccess(res, {
    data: dossier,
    message: 'Dossier patient récupéré avec succès.',
  });
});

// GET /api/me/accueil (patient only, route level) — home page in one
// request, no medical text (see getPatientAccueil).
export const getMyAccueil = asyncHandler(async (req, res) => {
  const accueil = await getPatientAccueil(requireOwnPatientId(req));
  return sendSuccess(res, {
    data: accueil,
    message: 'Accueil patient récupéré avec succès.',
  });
});

export const updateMyProfile = asyncHandler(async (req, res) => {
  const patient = await updateOwnPatientProfile(requireOwnPatientId(req), req.user.id, req.body);
  return sendSuccess(res, {
    data: { patient },
    message: 'Profil mis à jour avec succès.',
  });
});
