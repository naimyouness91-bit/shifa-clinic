import mysql from 'mysql2/promise';
import { env } from './env.js';

// Connection pool. All queries in this codebase MUST be parameterized
// (pool.query('... WHERE id = ?', [id])) - never string concatenation.
// Also: never SELECT password_hash into API responses.
export const pool = mysql.createPool({
  host: env.db.host,
  port: env.db.port,
  user: env.db.user,
  password: env.db.password,
  database: env.db.name,
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  multipleStatements: false,
  charset: 'utf8mb4',
});

export async function testConnection() {
  const [rows] = await pool.query('SELECT 1 AS ok, DATABASE() AS dbName');
  return rows[0];
}
