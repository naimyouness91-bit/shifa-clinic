import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import compression from 'compression';
import { env } from './config/env.js';
import { requestLogger } from './middleware/requestLogger.js';
import { apiLimiter } from './middleware/rateLimit.js';
import healthRoutes from './routes/health.routes.js';
import authRoutes from './routes/auth.routes.js';
import specialitesRoutes from './routes/specialites.routes.js';
import adminUsersRoutes from './routes/adminUsers.routes.js';
import medecinsRoutes from './routes/medecins.routes.js';
import patientsRoutes from './routes/patients.routes.js';
import meRoutes from './routes/me.routes.js';
import rendezVousRoutes from './routes/rendezVous.routes.js';
import consultationsRoutes from './routes/consultations.routes.js';
import ordonnancesRoutes from './routes/ordonnances.routes.js';
import paiementsRoutes from './routes/paiements.routes.js';
import receptionRoutes from './routes/reception.routes.js';
import reservationRoutes from './routes/reservation.routes.js';
import statsRoutes from './routes/stats.routes.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { sendSuccess } from './utils/ApiResponse.js';

const app = express();

app.use(helmet());
app.use(compression());
app.use(
  cors({
    origin(origin, callback) {
      // No Origin header (curl, health checks) is allowed; otherwise the
      // origin must be in the comma-separated CORS_ORIGIN allowlist.
      if (!origin || env.corsOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origine CORS non autorisée'));
    },
    credentials: true,
  })
);
app.use(requestLogger);
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use('/api', apiLimiter);

app.get('/', (req, res) => {
  return sendSuccess(res, {
    data: { name: 'Clinique API', health: '/api/health' },
    message: 'Clinique API is running',
  });
});

app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/specialites', specialitesRoutes);
app.use('/api/admin/users', adminUsersRoutes);
app.use('/api/medecins', medecinsRoutes);
app.use('/api/patients', patientsRoutes);
app.use('/api/me', meRoutes);
app.use('/api/rendez-vous', rendezVousRoutes);
app.use('/api/consultations', consultationsRoutes);
app.use('/api/ordonnances', ordonnancesRoutes);
app.use('/api/paiements', paiementsRoutes);
app.use('/api/reception', receptionRoutes);
app.use('/api/reservation', reservationRoutes);
app.use('/api/stats', statsRoutes);

// Unknown routes, then the global error handler (order matters).
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
