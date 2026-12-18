import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { listReservationSpecialites, listReservationMedecins } from '../services/reservation.service.js';

// Patient-only booking data (route level). The patient always comes from
// the token, never from a client-supplied id.
export const getSpecialites = asyncHandler(async (req, res) => {
  const result = await listReservationSpecialites();
  return sendSuccess(res, {
    data: result,
    message: 'Spécialités récupérées.',
  });
});

export const getMedecins = asyncHandler(async (req, res) => {
  if (!req.user.patient_id) {
    throw new ApiError(404, 'Aucun dossier patient lié à ce compte.');
  }
  const result = await listReservationMedecins(req.validatedQuery, req.user.patient_id);
  return sendSuccess(res, {
    data: result,
    message: 'Médecins récupérés.',
  });
});
