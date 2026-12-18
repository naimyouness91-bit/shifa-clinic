import { Router } from 'express';
import {
  getAllSpecialites,
  create,
  update,
  remove,
} from '../controllers/specialite.controller.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { validate, validateParams, validateQuery } from '../middleware/validate.js';
import { idParamSchema } from '../validators/common.validator.js';
import {
  listSpecialitesQuerySchema,
  createSpecialiteSchema,
  updateSpecialiteSchema,
} from '../validators/specialite.validator.js';

const router = Router();

router.get('/', authenticate, validateQuery(listSpecialitesQuerySchema), getAllSpecialites);
router.post('/', authenticate, authorize('admin'), validate(createSpecialiteSchema), create);
router.put('/:id', authenticate, authorize('admin'), validateParams(idParamSchema), validate(updateSpecialiteSchema), update);
router.delete('/:id', authenticate, authorize('admin'), validateParams(idParamSchema), remove);

export default router;
