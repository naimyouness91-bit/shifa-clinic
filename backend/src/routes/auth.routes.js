import { Router } from 'express';
import { register, login, me, adminCheck, changeMyPassword } from '../controllers/auth.controller.js';
import { validate } from '../middleware/validate.js';
import { authenticate, authorize } from '../middleware/auth.middleware.js';
import { loginLimiter } from '../middleware/rateLimit.js';
import { registerSchema, loginSchema, changePasswordSchema } from '../validators/auth.validator.js';

const router = Router();

router.post('/register', validate(registerSchema), register);
router.post('/login', loginLimiter, validate(loginSchema), login);
router.get('/me', authenticate, me);
router.patch('/password', authenticate, validate(changePasswordSchema), changeMyPassword);
router.get('/admin-check', authenticate, authorize('admin'), adminCheck);

export default router;
