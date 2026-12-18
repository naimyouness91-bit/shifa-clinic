import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { getUserProfileById } from '../services/auth.service.js';

// authenticate: verifies the Bearer token, reloads the user from the DB
// (so deactivated/deleted accounts lose access immediately), and
// attaches the public profile (with patient_id / medecin_id) to req.user.
async function authenticateHandler(req, res, next) {
  const header = req.headers.authorization || '';

  if (!header.startsWith('Bearer ')) {
    throw new ApiError(401, 'Token manquant. Veuillez vous connecter.');
  }

  const token = header.slice('Bearer '.length).trim();
  if (!token) {
    throw new ApiError(401, 'Token manquant. Veuillez vous connecter.');
  }

  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret);
  } catch {
    throw new ApiError(401, 'Token invalide ou expiré. Veuillez vous reconnecter.');
  }

  const user = await getUserProfileById(payload.id);
  if (!user) {
    throw new ApiError(401, 'Utilisateur introuvable. Veuillez vous reconnecter.');
  }

  if (!user.actif) {
    throw new ApiError(403, 'Compte désactivé. Veuillez contacter la clinique.');
  }

  req.user = user;
  next();
}

export const authenticate = asyncHandler(authenticateHandler);

// authorize(...roles): role-based access control, to run after authenticate.
// Example: router.get('/admin', authenticate, authorize('admin'), handler)
export function authorize(...roles) {
  return function authorizeMiddleware(req, res, next) {
    if (!req.user) {
      return next(new ApiError(401, 'Token manquant. Veuillez vous connecter.'));
    }
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, 'Accès refusé : rôle insuffisant.'));
    }
    return next();
  };
}
