import { ApiError } from '../utils/ApiError.js';
import { env } from '../config/env.js';

// Global error handler. Always returns { success, data, message } and
// never leaks password_hash, SQL, or stack traces to clients in production.
export function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  let statusCode = 500;
  let message = 'Erreur interne du serveur.';

  // Malformed JSON body (express.json parse failure).
  if (err && (err.type === 'entity.parse.failed' || (err instanceof SyntaxError && 'body' in err))) {
    return res.status(400).json({
      success: false,
      data: null,
      message: 'Corps de requête JSON invalide.',
    });
  }

  // Payload too large (express.json 100kb limit).
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({
      success: false,
      data: null,
      message: 'Requête trop volumineuse.',
    });
  }

  if (err instanceof ApiError) {
    statusCode = err.statusCode;
    message = err.message;
  } else if (err && typeof err === 'object' && 'statusCode' in err) {
    statusCode = err.statusCode;
    message = err.message || message;
  }

  if (statusCode >= 500) {
    console.error(err);
  }

  return res.status(statusCode).json({
    success: false,
    data: null,
    message,
    ...(env.nodeEnv !== 'production' && statusCode >= 500 ? { debug: err.message } : {}),
  });
}

export function notFoundHandler(req, res) {
  return res.status(404).json({
    success: false,
    data: null,
    message: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}
