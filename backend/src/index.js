import app from './app.js';
import { env } from './config/env.js';
import { pool, testConnection } from './config/db.js';

async function start() {
  try {
    const row = await testConnection();
    console.log(`Database connected: ${row.dbName} (${env.db.host}:${env.db.port})`);
  } catch (error) {
    console.error('Database connection FAILED:', error.code || '', error.message);
    console.error('Check: MySQL started in XAMPP (C:\\xampp_FN\\xampp-control.exe)? Port 3306 free? backend/.env correct?');
  }

  const server = app.listen(env.port, () => {
    console.log(`Clinique backend listening on http://localhost:${env.port}`);
    console.log(`Health check: http://localhost:${env.port}/api/health`);
  });

  // Explicit startup errors instead of an unhandled crash (EADDRINUSE =
  // another instance is already running on this port — leave it alone).
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(`\n✗ Port ${env.port} déjà utilisé : un backend Clinique est probablement déjà démarré.`);
      console.error(`  Vérifiez-le ici : http://localhost:${env.port}/api/health`);
      console.error(`  Pour arrêter l'instance en cours : npm run stop`);
      console.error(`  (ou fermez le terminal qui l'a lancée avec Ctrl+C)`);
    } else {
      console.error('Erreur de démarrage du serveur :', error.message);
    }
    process.exit(1);
  });

  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    console.log(`\n${signal} reçu, arrêt du serveur...`);
    // Force exit if connections keep-alive prevent a clean close.
    const forceTimer = setTimeout(() => {
      console.error('Arrêt forcé après 10 s (connexions ouvertes).');
      process.exit(1);
    }, 10000);
    forceTimer.unref();
    server.close(async () => {
      clearTimeout(forceTimer);
      try {
        await pool.end();
      } catch {
        // Pool already closed: nothing to do.
      }
      console.log('Serveur arrêté proprement.');
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  if (process.platform === 'win32') {
    process.on('SIGBREAK', () => shutdown('SIGBREAK'));
  }
}

start();
