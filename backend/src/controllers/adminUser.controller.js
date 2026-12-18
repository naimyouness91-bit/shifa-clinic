import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import {
  listUsers,
  getUserByIdOrAdmin,
  countUsers,
  createUser,
  updateUser,
  resetUserPassword,
  setUserActif,
} from '../services/user.service.js';

export const getAllUsers = asyncHandler(async (req, res) => {
  const result = await listUsers(req.validatedQuery);
  return sendSuccess(res, {
    data: result,
    message: 'Liste des utilisateurs récupérée.',
  });
});

// GET /api/admin/users/:id - admin-only detail (row click / deep link).
export const getUserById = asyncHandler(async (req, res) => {
  const user = await getUserByIdOrAdmin(req.params.id);
  return sendSuccess(res, {
    data: { user },
    message: 'Utilisateur récupéré.',
  });
});

// GET /api/admin/users/compteurs - admin-only aggregate counts
// (one query): { equipe, patients, total, admins, secretaires, medecins,
// inactifs, equipe_jamais_connectes }.
export const getCompteurs = asyncHandler(async (req, res) => {
  const compteurs = await countUsers();
  return sendSuccess(res, {
    data: compteurs,
    message: 'Comptes récupérés.',
  });
});

export const create = asyncHandler(async (req, res) => {
  const user = await createUser(req.body);
  return sendSuccess(res, {
    statusCode: 201,
    data: { user },
    message: 'Utilisateur créé avec succès.',
  });
});

export const update = asyncHandler(async (req, res) => {
  const user = await updateUser(req.params.id, req.body);
  return sendSuccess(res, {
    data: { user },
    message: 'Utilisateur mis à jour avec succès.',
  });
});

export const resetPassword = asyncHandler(async (req, res) => {
  const user = await resetUserPassword(req.params.id, req.body.password);
  return sendSuccess(res, {
    data: { user },
    message: 'Mot de passe réinitialisé avec succès.',
  });
});

export const setActif = asyncHandler(async (req, res) => {
  const user = await setUserActif(req.params.id, req.body.actif, req.user.id);
  return sendSuccess(res, {
    data: { user },
    message: req.body.actif ? 'Utilisateur activé avec succès.' : 'Utilisateur désactivé avec succès.',
  });
});
