import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getReceptionResume } from '../services/reception.service.js';

// GET /api/reception/resume (secretaire/admin) — one request for the whole
// reception dashboard. Non-medical fields only (see reception.service.js).
export const getResume = asyncHandler(async (req, res) => {
  const resume = await getReceptionResume();
  return sendSuccess(res, {
    data: resume,
    message: 'Résumé accueil récupéré.',
  });
});
