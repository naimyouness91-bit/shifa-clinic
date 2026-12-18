import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// backend/.env (src/config -> backend/)
dotenv.config({ path: path.join(__dirname, '../../.env') });

export const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  // CORS_ORIGIN accepts a comma-separated list of allowed origins.
  corsOrigins: (process.env.CORS_ORIGIN || 'http://localhost:5173,http://127.0.0.1:5173')
    .split(',')
    .map((o) => o.trim())
    .filter(Boolean),
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    name: process.env.DB_NAME || 'clinique_db',
  },
  jwtSecret: process.env.JWT_SECRET || 'dev-only-insecure-secret-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '1d',
  clinic: {
    name: process.env.CLINIC_NAME || 'Clinique',
    address: process.env.CLINIC_ADDRESS || '12, avenue Mohammed V, Casablanca',
    phone: process.env.CLINIC_PHONE || '+212 6 00 00 00 00',
  },
};

if (env.nodeEnv === 'production') {
  const secret = process.env.JWT_SECRET || '';
  if (!secret || secret.length < 32 || secret === 'change-me-to-a-long-random-secret') {
    throw new Error(
      'JWT_SECRET_REFUSED: en production, JWT_SECRET est requis (32 caractères minimum, valeur par défaut interdite).'
    );
  }
}
