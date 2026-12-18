import { sendSuccess } from '../utils/ApiResponse.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { ApiError } from '../utils/ApiError.js';
import { registerPatient, loginUser, getMyProfileById, changePassword } from '../services/auth.service.js';

export const register = asyncHandler(async (req, res) => {
  const { user, patient_id } = await registerPatient(req.body);
  return sendSuccess(res, {
    statusCode: 201,
    data: { user, patient_id },
    message: 'Compte patient créé avec succès.',
  });
});

export const login = asyncHandler(async (req, res) => {
  const { token, user } = await loginUser(req.body);
  return sendSuccess(res, {
    data: { token, user },
    message: 'Connexion réussie.',
  });
});

export const me = asyncHandler(async (req, res) => {
  const user = await getMyProfileById(req.user.id);
  if (!user) {
    throw new ApiError(404, 'Utilisateur introuvable.');
  }
  return sendSuccess(res, {
    data: {
      user,
      patient_id: user.patient_id,
      medecin_id: user.medecin_id,
    },
    message: 'Utilisateur connecté.',
  });
});

export const changeMyPassword = asyncHandler(async (req, res) => {
  await changePassword(req.user.id, req.body);
  return sendSuccess(res, {
    data: null,
    message: 'Mot de passe mis à jour avec succès.',
  });
});

// Test route proving authorize('admin') works (see auth.middleware.js).
export const adminCheck = asyncHandler(async (req, res) => {
  return sendSuccess(res, {
    data: {
      check: 'admin',
      user: {
        id: req.user.id,
        email: req.user.email,
        role: req.user.role,
      },
    },
    message: 'Accès administrateur confirmé.',
  });
});
