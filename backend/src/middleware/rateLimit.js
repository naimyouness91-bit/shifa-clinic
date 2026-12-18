import { rateLimit } from 'express-rate-limit';
import { env } from '../config/env.js';

// Login brute-force protection:
// production: 10 attempts / 15 min / IP — development: relaxed to 100.
export const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: env.nodeEnv === 'production' ? 10 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    return res.status(429).json({
      success: false,
      data: null,
      message: 'Trop de tentatives de connexion. Veuillez réessayer dans 15 minutes.',
    });
  },
});

// Global API limiter: 300 requests / 15 minutes / IP on /api.
export const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 300,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    return res.status(429).json({
      success: false,
      data: null,
      message: 'Trop de requêtes. Veuillez réessayer dans quelques minutes.',
    });
  },
});
