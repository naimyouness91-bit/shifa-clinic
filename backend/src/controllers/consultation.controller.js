import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  createConsultation,
  getConsultationDetail,
  updateConsultation,
  listConsultations,
} from '../services/consultation.service.js';
import {
  createOrdonnance,
  getOrdonnanceDetail,
  updateOrdonnance,
  listOrdonnances,
} from '../services/ordonnance.service.js';
import { buildOrdonnancePdfBuffer } from '../services/pdf.service.js';

function viewerOf(req) {
  return {
    role: req.user.role,
    userId: req.user.id,
    patientId: req.user.patient_id,
    medecinId: req.user.medecin_id,
  };
}

// --- Consultations ----------------------------------------------------------

export const create = asyncHandler(async (req, res) => {
  const consultation = await createConsultation(req.body, viewerOf(req));
  return sendSuccess(res, {
    statusCode: 201,
    data: { consultation },
    message: 'Consultation créée avec succès.',
  });
});

export const getOne = asyncHandler(async (req, res) => {
  const consultation = await getConsultationDetail(req.params.id, viewerOf(req));
  return sendSuccess(res, {
    data: { consultation },
    message: 'Consultation récupérée avec succès.',
  });
});

export const update = asyncHandler(async (req, res) => {
  const consultation = await updateConsultation(req.params.id, req.body, viewerOf(req));
  return sendSuccess(res, {
    data: { consultation },
    message: 'Consultation mise à jour avec succès.',
  });
});

export const getAll = asyncHandler(async (req, res) => {
  const result = await listConsultations(req.validatedQuery, viewerOf(req));
  return sendSuccess(res, {
    data: result,
    message: 'Liste des consultations récupérée.',
  });
});

// --- Ordonnances ------------------------------------------------------------
// (handlers for routes mounted under /consultations and /ordonnances)

export const createOrdonnanceForConsultation = asyncHandler(async (req, res) => {
  const ordonnance = await createOrdonnance(req.params.id, req.body, viewerOf(req));
  return sendSuccess(res, {
    statusCode: 201,
    data: { ordonnance },
    message: 'Ordonnance créée avec succès.',
  });
});

export const getOrdonnance = asyncHandler(async (req, res) => {
  const ordonnance = await getOrdonnanceDetail(req.params.id, viewerOf(req));
  return sendSuccess(res, {
    data: { ordonnance },
    message: 'Ordonnance récupérée avec succès.',
  });
});

export const updateOrdonnanceById = asyncHandler(async (req, res) => {
  const ordonnance = await updateOrdonnance(req.params.id, req.body, viewerOf(req));
  return sendSuccess(res, {
    data: { ordonnance },
    message: 'Ordonnance mise à jour avec succès.',
  });
});

export const getAllOrdonnances = asyncHandler(async (req, res) => {
  const result = await listOrdonnances(req.validatedQuery, viewerOf(req));
  return sendSuccess(res, {
    data: result,
    message: 'Liste des ordonnances récupérée.',
  });
});

// Same access rules as GET /ordonnances/:id (enforced by the service),
// then stream the PDF (pure builder in pdf.service.js).
export const downloadOrdonnancePdf = asyncHandler(async (req, res) => {
  const ordonnance = await getOrdonnanceDetail(req.params.id, viewerOf(req));
  const buffer = await buildOrdonnancePdfBuffer(ordonnance);

  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader(
    'Content-Disposition',
    `inline; filename="${ordonnance.numero}.pdf"`
  );
  res.setHeader('Content-Length', buffer.length);
  return res.status(200).send(buffer);
});
