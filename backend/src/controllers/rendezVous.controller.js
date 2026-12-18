import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  getFreeSlots,
  createRendezVous,
  listRendezVous,
  getRendezVousDetail,
  getTodayAgenda,
  getAgendaDay,
  getCompteurs,
  changeStatut,
  rescheduleRendezVous,
} from '../services/rendezVous.service.js';

function viewerOf(req) {
  return {
    role: req.user.role,
    userId: req.user.id,
    patientId: req.user.patient_id,
    medecinId: req.user.medecin_id,
  };
}

// GET /api/medecins/:id/creneaux?date=YYYY-MM-DD
export const getCreneaux = asyncHandler(async (req, res) => {
  const result = await getFreeSlots(req.params.id, req.validatedQuery.date, req.user.role);
  return sendSuccess(res, {
    data: result,
    message: 'Créneaux libres récupérés avec succès.',
  });
});

export const create = asyncHandler(async (req, res) => {
  const rendezVous = await createRendezVous(req.body, viewerOf(req));
  return sendSuccess(res, {
    statusCode: 201,
    data: { rendez_vous: rendezVous },
    message: 'Rendez-vous créé avec succès.',
  });
});

export const getAll = asyncHandler(async (req, res) => {
  const result = await listRendezVous(req.validatedQuery, viewerOf(req));
  return sendSuccess(res, {
    data: result,
    message: 'Liste des rendez-vous récupérée.',
  });
});

export const getToday = asyncHandler(async (req, res) => {
  const result = await getTodayAgenda(viewerOf(req));
  return sendSuccess(res, {
    data: result,
    message: "Agenda du jour récupéré avec succès.",
  });
});

export const getAgenda = asyncHandler(async (req, res) => {
  const agenda = await getAgendaDay(req.validatedQuery.date);
  return sendSuccess(res, {
    data: agenda,
    message: 'Agenda du jour récupéré avec succès.',
  });
});

export const getCompteursHandler = asyncHandler(async (req, res) => {
  const compteurs = await getCompteurs(viewerOf(req));
  return sendSuccess(res, {
    data: compteurs,
    message: 'Compteurs des rendez-vous récupérés avec succès.',
  });
});

export const getOne = asyncHandler(async (req, res) => {
  const rendezVous = await getRendezVousDetail(req.params.id, viewerOf(req));
  return sendSuccess(res, {
    data: { rendez_vous: rendezVous },
    message: 'Rendez-vous récupéré avec succès.',
  });
});

export const patchStatut = asyncHandler(async (req, res) => {
  const rendezVous = await changeStatut(req.params.id, req.body.statut, viewerOf(req));
  return sendSuccess(res, {
    data: { rendez_vous: rendezVous },
    message: 'Statut du rendez-vous mis à jour avec succès.',
  });
});

export const reporter = asyncHandler(async (req, res) => {
  const rendezVous = await rescheduleRendezVous(req.params.id, req.body.date_debut, viewerOf(req));
  return sendSuccess(res, {
    data: { rendez_vous: rendezVous },
    message: 'Rendez-vous reporté avec succès.',
  });
});
