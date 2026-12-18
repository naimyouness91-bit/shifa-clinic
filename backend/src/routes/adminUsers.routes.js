import { Router } from 'express';
import {
  getAllUsers,
  getUserById,
  getCompteurs,
  create,
  update,
  resetPassword,
  setActif,
} from '../controllers/adminUser.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate, validateParams, validateQuery } from '../middleware/validate.js';
import { idParamSchema, actifBodySchema } from '../validators/common.validator.js';
import {
  listUsersQuerySchema,
  createUserSchema,
  updateUserSchema,
  resetPasswordSchema,
} from '../validators/user.validator.js';

const router = Router();

// All /api/admin/users routes are admin-only. No DELETE route exists:
// accounts are deactivated (PATCH /:id/actif), never hard-deleted.
router.use(authenticate, authorize('admin'));

router.get('/', validateQuery(listUsersQuerySchema), getAllUsers);
// Static routes must be registered before the '/:id' route.
router.get('/compteurs', getCompteurs);
router.get('/:id', validateParams(idParamSchema), getUserById);
router.post('/', validate(createUserSchema), create);
router.put('/:id', validateParams(idParamSchema), validate(updateUserSchema), update);
router.patch('/:id/password', validateParams(idParamSchema), validate(resetPasswordSchema), resetPassword);
router.patch('/:id/actif', validateParams(idParamSchema), validate(actifBodySchema), setActif);

export default router;
