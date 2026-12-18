// Wraps async route handlers so rejected promises reach the error handler.
// The wrapped function keeps the original handler name (route auditing).
export function asyncHandler(fn) {
  const wrapped = (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  Object.defineProperty(wrapped, 'name', { value: fn.name || 'asyncHandlerWrapped' });
  return wrapped;
}
