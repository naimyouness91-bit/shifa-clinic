// Consistent JSON envelope used by every endpoint:
// { success: boolean, data: any, message: string }
export function sendSuccess(res, { statusCode = 200, data = null, message = 'Success' } = {}) {
  return res.status(statusCode).json({ success: true, data, message });
}
