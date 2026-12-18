import { ZodError } from 'zod';
import { ApiError } from '../utils/ApiError.js';

// validate(schema) parses req.body with zod and replaces it with the
// validated/coerced value. Unknown fields (e.g. a forged "role") are
// stripped by zod, and services always set the role explicitly.
export function validate(schema) {
  return (req, res, next) => {
    try {
      req.body = schema.parse(req.body ?? {});
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const first = error.issues[0];
        return next(new ApiError(400, first?.message || 'Données invalides.'));
      }
      return next(error);
    }
  };
}

// Same idea for route params (e.g. :id coerced to a positive integer).
export function validateParams(schema) {
  return (req, res, next) => {
    try {
      req.params = schema.parse(req.params ?? {});
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const first = error.issues[0];
        return next(new ApiError(400, first?.message || 'Paramètre invalide.'));
      }
      return next(error);
    }
  };
}

// Query strings are getter-only on req in Express 4, so the parsed value
// (with defaults and coercions) is exposed as req.validatedQuery instead.
export function validateQuery(schema) {
  return (req, res, next) => {
    try {
      req.validatedQuery = schema.parse(req.query ?? {});
      next();
    } catch (error) {
      if (error instanceof ZodError) {
        const first = error.issues[0];
        return next(new ApiError(400, first?.message || 'Paramètre invalide.'));
      }
      return next(error);
    }
  };
}
