import { pool } from '../config/db.js';
import { sendSuccess } from '../utils/ApiResponse.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

// GET /api/health - tests that the API and the MySQL database are up.
export const getHealth = asyncHandler(async (req, res) => {
  let dbRow;
  try {
    const [rows] = await pool.query('SELECT 1 AS ok, DATABASE() AS dbName');
    dbRow = rows[0];
  } catch (error) {
    console.error('Health check DB failure:', error.message);
    throw new ApiError(503, 'Database connection failed');
  }

  return sendSuccess(res, {
    data: {
      status: 'ok',
      database: 'connected',
      dbName: dbRow.dbName,
      timestamp: new Date().toISOString(),
    },
    message: 'Clinique API is healthy',
  });
});
