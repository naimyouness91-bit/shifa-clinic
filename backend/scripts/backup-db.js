// Exports clinique_db to a timestamped .sql file in backups/ via mysqldump.
// Usage: npm run db:backup   (from the backend/ folder)
// mysqldump lookup order:
//   1. MYSQLDUMP_PATH env var (full path to mysqldump.exe)
//   2. C:\xampp_FN\mysql\bin\mysqldump.exe (XAMPP on this machine)
//   3. C:\xampp\mysql\bin\mysqldump.exe
//   4. "mysqldump" found in PATH
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.join(__dirname, '../.env') });

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = process.env.DB_PORT || '3306';
const DB_USER = process.env.DB_USER || 'root';
const DB_PASSWORD = process.env.DB_PASSWORD || '';
const DB_NAME = process.env.DB_NAME || 'clinique_db';

const CANDIDATES = [
  process.env.MYSQLDUMP_PATH,
  'C:\\xampp_FN\\mysql\\bin\\mysqldump.exe',
  'C:\\xampp\\mysql\\bin\\mysqldump.exe',
  'mysqldump',
].filter(Boolean);

const mysqldumpBin = CANDIDATES.find((candidate) => {
  if (!candidate.includes('\\')) return true; // PATH command, let the OS resolve it
  return fs.existsSync(candidate);
});

if (!mysqldumpBin) {
  console.error('mysqldump introuvable. Définissez MYSQLDUMP_PATH ou installez XAMPP (C:\\xampp_FN).');
  process.exit(1);
}

function timestamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return (
    `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}` +
    `-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`
  );
}

const backupsDir = path.join(__dirname, '../backups');
fs.mkdirSync(backupsDir, { recursive: true });
const outputPath = path.join(backupsDir, `${DB_NAME}-${timestamp()}.sql`);

const args = [
  `--host=${DB_HOST}`,
  `--port=${DB_PORT}`,
  `--user=${DB_USER}`,
  '--single-transaction',
  '--routines',
  '--triggers',
  '--result-file=' + outputPath,
  DB_NAME,
];
// MYSQL_PWD avoids exposing the password in the process command line.
const env = { ...process.env, MYSQL_PWD: DB_PASSWORD };

console.log(`Sauvegarde de ${DB_NAME} vers ${outputPath} ...`);
const child = spawn(mysqldumpBin, args, { env, stdio: 'inherit' });

child.on('error', (error) => {
  console.error(`Échec de la sauvegarde : ${error.message}`);
  process.exit(1);
});

child.on('close', (code) => {
  if (code !== 0) {
    console.error(`mysqldump a échoué (code ${code}). Vérifiez que MariaDB est démarré.`);
    process.exit(code ?? 1);
  }
  const { size } = fs.statSync(outputPath);
  console.log(`Sauvegarde terminée : ${outputPath} (${(size / 1024).toFixed(1)} Ko)`);
});
