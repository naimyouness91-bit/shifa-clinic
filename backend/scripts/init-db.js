// Rebuilds the clinique_db database from ../../database/schema.sql.
// Usage: npm run db:init   (from the backend/ folder)
//
// WARNING: this script runs "DROP DATABASE IF EXISTS clinique_db;" BEFORE
// executing schema.sql, so ALL DATA in clinique_db will be permanently deleted.
// It refuses to run when NODE_ENV=production.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import mysql from 'mysql2/promise';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

dotenv.config({ path: path.join(__dirname, '../.env') });

if (process.env.NODE_ENV === 'production') {
  console.error('REFUSED: db:init is destructive (DROP DATABASE) and must not run in production.');
  console.error('Unset NODE_ENV=production (development only) to rebuild clinique_db.');
  process.exit(1);
}

const EXPECTED_TABLES = [
  'users',
  'specialites',
  'medecins',
  'horaires_medecin',
  'patients',
  'rendez_vous',
  'consultations',
  'ordonnances',
  'ordonnance_lignes',
  'paiements',
];

const config = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  multipleStatements: true,
};

async function main() {
  const schemaPath = path.join(__dirname, '../../database/schema.sql');

  if (!fs.existsSync(schemaPath)) {
    throw new Error(`schema.sql not found at ${schemaPath}`);
  }

  const sql = fs.readFileSync(schemaPath, 'utf8');

  console.log(`Connecting to ${config.host}:${config.port} as ${config.user}...`);
  const connection = await mysql.createConnection(config);

  try {
    console.log('============================================================');
    console.log('WARNING: DROP DATABASE IF EXISTS clinique_db;');
    console.log('ALL DATA in clinique_db will be permanently deleted.');
    console.log('This is a clean rebuild for development only.');
    console.log('============================================================');

    await connection.query('DROP DATABASE IF EXISTS clinique_db;');
    console.log('Dropped database clinique_db (if it existed).');

    console.log(`Executing ${schemaPath}...`);
    await connection.query(sql);
    console.log('schema.sql executed successfully.');

    await connection.query('USE clinique_db');

    console.log('\n--- SHOW TABLES ---');
    const [tables] = await connection.query('SHOW TABLES');
    const found = tables.map((row) => Object.values(row)[0]);
    for (const name of found) console.log(name);
    console.log(`Total tables shown: ${found.length}`);

    const missing = EXPECTED_TABLES.filter((t) => !found.includes(t));
    if (missing.length > 0) {
      console.error(`MISSING expected tables: ${missing.join(', ')}`);
      process.exitCode = 1;
    } else {
      console.log('\nAll 10 expected tables are present.');
    }

    for (const table of EXPECTED_TABLES) {
      if (!found.includes(table)) continue;
      console.log(`\n--- DESCRIBE ${table} ---`);
      const [columns] = await connection.query(`DESCRIBE \`${table}\``);
      for (const col of columns) {
        console.log(
          `${col.Field}\t${col.Type}\t${col.Null}\t${col.Key}\t${col.Default ?? 'NULL'}\t${col.Extra}`
        );
      }
    }

    console.log('\nNote: schema.sql creates no account. Run "npm run seed" to create real bcrypt accounts.');
  } finally {
    await connection.end();
  }
}

main().catch((error) => {
  console.error('\nDatabase initialization FAILED.');
  console.error(`Error code: ${error.code || '(none)'}`);
  console.error(`Error message: ${error.message}`);
  console.error('\nWhat to check:');
  console.error('1. Is MySQL/MariaDB started? Open C:\\xampp_FN\\xampp-control.exe and start MySQL.');
  console.error('2. Is port 3306 listening/free? Run: netstat -ano | findstr :3306');
  console.error('3. Are DB_HOST / DB_PORT / DB_USER / DB_PASSWORD in backend/.env correct?');
  process.exit(1);
});
