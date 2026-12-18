import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  listSpecialites,
  createSpecialite,
  updateSpecialite,
  deleteSpecialite,
} from '../services/specialite.service.js';

export const getAllSpecialites = asyncHandler(async (req, res) => {
  const specialites = await listSpecialites(req.validatedQuery, req.user.role);
  return sendSuccess(res, {
    data: { specialites },
    message: 'Liste des spécialités récupérée.',
  });
});

export const create = asyncHandler(async (req, res) => {
  const specialite = await createSpecialite(req.body);
  return sendSuccess(res, {
    statusCode: 201,
    data: { specialite },
    message: 'Spécialité créée avec succès.',
  });
});

export const update = asyncHandler(async (req, res) => {
  const specialite = await updateSpecialite(req.params.id, req.body);
  return sendSuccess(res, {
    data: { specialite },
    message: 'Spécialité mise à jour avec succès.',
  });
});

export const remove = asyncHandler(async (req, res) => {
  const { id } = await deleteSpecialite(req.params.id);
  return sendSuccess(res, {
    data: { id },
    message: 'Spécialité supprimée avec succès.',
  });
});
