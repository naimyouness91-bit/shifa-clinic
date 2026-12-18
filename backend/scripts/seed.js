// Idempotent seed: creates real bcrypt accounts (password "Test1234!"
// for every seeded account) without duplicating anything on re-run.
// Usage: npm run seed   (from backend/, after npm run db:init)
import bcrypt from 'bcrypt';
import { pool } from '../src/config/db.js';

const PASSWORD = 'Test1234!';
const BCRYPT_ROUNDS = 10;

const WEEKDAYS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi'];
const SHIFTS = [
  { heure_debut: '09:00:00', heure_fin: '12:00:00', duree_creneau_minutes: 30 },
  { heure_debut: '14:00:00', heure_fin: '17:00:00', duree_creneau_minutes: 30 },
];

let passwordHash;

// Dates for the seeded login history (relative to "now" so the demo stays
// realistic). Format: 'YYYY-MM-DD HH:MM:SS' (wall clock).
function dateAgoDays(days) {
  const d = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
}

function dateMonthsAgo(months) {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  d.setDate(1);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} 08:00:00`;
}

// Seeded accounts: staff (admin, secretaire, medecins) get created_at
// spread over the last 12-18 months (before any activity) and realistic
// last_login_at (most staff within the last days, one secretary 3 weeks
// ago, one medecin never connected). Patient accounts: about 60 percent
// with a login in the last 3 months, the rest never. Patient
// created_at stays as seeded.
const USER_HISTORY = [
  ['admin@clinique.ma', dateMonthsAgo(15), dateAgoDays(3)],
  ['secretaire@clinique.ma', dateMonthsAgo(14), dateAgoDays(21)],
  ['dr.alami@clinique.ma', dateMonthsAgo(12), dateAgoDays(5)],
  ['dr.benani@clinique.ma', dateMonthsAgo(17), null],
  ['patient1@test.ma', null, dateAgoDays(10)],
  ['patient2@test.ma', null, null],
  ['patient3@test.ma', null, dateAgoDays(40)],
];

async function applyUserHistory() {
  for (const [email, createdAt, lastLoginAt] of USER_HISTORY) {
    // Patients keep their created_at (only last_login_at is set).
    if (createdAt !== null) {
      await pool.query('UPDATE users SET created_at = ? WHERE email = ?', [createdAt, email]);
    }
    await pool.query('UPDATE users SET last_login_at = ? WHERE email = ?', [lastLoginAt, email]);
  }
}

async function ensureSpecialite(nom, description) {
  const [rows] = await pool.query('SELECT id FROM specialites WHERE nom = ? LIMIT 1', [nom]);
  if (rows.length > 0) {
    // Keep seeded descriptions in sync on re-run (no placeholder text).
    await pool.query(
      'UPDATE specialites SET description = ? WHERE id = ? AND (description IS NULL OR description <> ?)',
      [description, rows[0].id, description]
    );
    console.log(`specialite exists: ${nom} (#${rows[0].id})`);
    return rows[0].id;
  }
  const [result] = await pool.query(
    'INSERT INTO specialites (nom, description) VALUES (?, ?)',
    [nom, description]
  );
  console.log(`specialite created: ${nom} (#${result.insertId})`);
  return result.insertId;
}

async function ensureUser({ nom, prenom, email, role, telephone }) {
  const [rows] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
  if (rows.length > 0) {
    // Keep seeded contact details in sync on re-run (e.g. realistic phones).
    await pool.query('UPDATE users SET telephone = ? WHERE id = ? AND telephone <> ?', [telephone, rows[0].id, telephone]);
    console.log(`user exists: ${email} (${role}, #${rows[0].id})`);
    return rows[0].id;
  }
  const [result] = await pool.query(
    'INSERT INTO users (nom, prenom, email, password_hash, role, telephone, actif) VALUES (?, ?, ?, ?, ?, ?, 1)',
    [nom, prenom, email, passwordHash, role, telephone]
  );
  console.log(`user created: ${email} (${role}, #${result.insertId})`);
  return result.insertId;
}

async function ensureMedecin(userId, { specialiteId, numero_ordre, tarif_consultation, bio }) {
  await pool.query(
    `INSERT INTO medecins (user_id, specialite_id, numero_ordre, tarif_consultation, bio)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       specialite_id = VALUES(specialite_id),
       numero_ordre = VALUES(numero_ordre),
       tarif_consultation = VALUES(tarif_consultation),
       bio = VALUES(bio)`,
    [userId, specialiteId, numero_ordre, tarif_consultation, bio]
  );

  const [rows] = await pool.query('SELECT id FROM medecins WHERE user_id = ? LIMIT 1', [userId]);
  const medecinId = rows[0].id;

  // Monday-Friday, 09:00-12:00 and 14:00-17:00, 30-minute slots.
  for (const jour of WEEKDAYS) {
    for (const shift of SHIFTS) {
      await pool.query(
        `INSERT INTO horaires_medecin (medecin_id, jour_semaine, heure_debut, heure_fin, duree_creneau_minutes)
         VALUES (?, ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           heure_fin = VALUES(heure_fin),
           duree_creneau_minutes = VALUES(duree_creneau_minutes)`,
        [medecinId, jour, shift.heure_debut, shift.heure_fin, shift.duree_creneau_minutes]
      );
    }
  }
  console.log(`medecin ready: #${medecinId} (10 horaires lun-ven)`);
  return medecinId;
}

async function ensurePatient(userId, patient) {
  const [rows] = await pool.query('SELECT id FROM patients WHERE user_id = ? LIMIT 1', [userId]);
  if (rows.length > 0) {
    console.log(`patient exists: #${rows[0].id} (user #${userId})`);
    return rows[0].id;
  }
  const [result] = await pool.query(
    `INSERT INTO patients
       (user_id, cin, nom, prenom, date_naissance, sexe, telephone, adresse, groupe_sanguin, allergies, antecedents, mutuelle)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      userId,
      patient.cin,
      patient.nom,
      patient.prenom,
      patient.date_naissance,
      patient.sexe,
      patient.telephone,
      patient.adresse,
      patient.groupe_sanguin,
      patient.allergies,
      patient.antecedents,
      patient.mutuelle,
    ]
  );
  console.log(`patient created: #${result.insertId} (cin ${patient.cin})`);
  return result.insertId;
}

async function main() {
  passwordHash = await bcrypt.hash(PASSWORD, BCRYPT_ROUNDS);

  // Remove the legacy placeholder account if an old DB still has it.
  const [deleted] = await pool.query(
    "DELETE FROM users WHERE email = 'admin@clinique.local' AND password_hash = 'HASH_A_GENERER'"
  );
  if (deleted.affectedRows > 0) {
    console.log(`placeholder admin removed (${deleted.affectedRows} row)`);
  }

  const cardiologieId = await ensureSpecialite('Cardiologie', 'Maladies du cœur et du système cardiovasculaire.');
  const medecineGeneraleId = await ensureSpecialite('Médecine générale', 'Soins primaires et suivi médical général.');

  await ensureUser({
    nom: 'Tazi', prenom: 'Hicham', email: 'admin@clinique.ma', role: 'admin', telephone: '0600000000',
  });
  await ensureUser({
    nom: 'Benali', prenom: 'Nadia', email: 'secretaire@clinique.ma', role: 'secretaire', telephone: '0600000001',
  });

  const alamiUserId = await ensureUser({
    nom: 'Alami', prenom: 'Sara', email: 'dr.alami@clinique.ma', role: 'medecin', telephone: '0661452738',
  });
  await ensureMedecin(alamiUserId, {
    specialiteId: cardiologieId,
    numero_ordre: 'MA-CARD-001',
    tarif_consultation: 300.0,
    bio: 'Cardiologue, prise en charge des maladies cardiovasculaires.',
  });

  const benaniUserId = await ensureUser({
    nom: 'Benani', prenom: 'Omar', email: 'dr.benani@clinique.ma', role: 'medecin', telephone: '0778364512',
  });
  await ensureMedecin(benaniUserId, {
    specialiteId: medecineGeneraleId,
    numero_ordre: 'MA-MG-002',
    tarif_consultation: 200.0,
    bio: 'Médecin généraliste, suivi des patients et médecine préventive.',
  });

  const patients = [
    {
      nom: 'Berrada', prenom: 'Imane', email: 'patient1@test.ma', telephone: '0611111111',
      cin: 'AB123456', date_naissance: '1990-05-12', sexe: 'femme',
      adresse: 'Rue 1, Casablanca', groupe_sanguin: 'O+',
      allergies: 'Penicilline', antecedents: 'Asthme leger', mutuelle: 'CNSS',
    },
    {
      nom: 'Cherkaoui', prenom: 'Mehdi', email: 'patient2@test.ma', telephone: '0622222222',
      cin: 'CD789012', date_naissance: '1985-09-03', sexe: 'homme',
      adresse: 'Rue 2, Rabat', groupe_sanguin: 'A+',
      allergies: 'Arachides', antecedents: 'Aucun antecedent notable', mutuelle: 'Mutuelle familiale',
    },
    {
      nom: 'Idrissi', prenom: 'Salma', email: 'patient3@test.ma', telephone: '0633333333',
      cin: 'EF345678', date_naissance: '2000-01-25', sexe: 'femme',
      adresse: 'Rue 3, Marrakech', groupe_sanguin: 'B+',
      allergies: 'Aucune allergie connue', antecedents: 'Diabete type 1 dans la famille', mutuelle: 'CNOPS',
    },
  ];

  for (const patient of patients) {
    const userId = await ensureUser({
      nom: patient.nom, prenom: patient.prenom, email: patient.email, role: 'patient', telephone: patient.telephone,
    });
    await ensurePatient(userId, patient);
  }

  await applyUserHistory();

  console.log('\nSeed complete. All seeded accounts use password "Test1234!".');
  console.log('Accounts: admin@clinique.ma, secretaire@clinique.ma, dr.alami@clinique.ma,');
  console.log('          dr.benani@clinique.ma, patient1@test.ma, patient2@test.ma, patient3@test.ma');
}

main()
  .catch((error) => {
    console.error('Seed FAILED:', error.code || '', error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
