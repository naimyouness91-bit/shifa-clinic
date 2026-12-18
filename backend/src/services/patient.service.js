import { pool } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { nowLocalString } from '../utils/datetime.js';
import { SOLDE_PAID_SQL, toMoney } from './paiement.service.js';
import { canPatientCancel, getProchainCreneauLibreByMedecin } from './rendezVous.service.js';

// Field-level authorization for PUT /patients/:id, enforced HERE in the
// service in addition to zod stripping in the validator:
//  - admin      : identity/contact + medical fields
//  - secretaire : identity/contact only (nom, prenom, cin, date_naissance,
//                 sexe, telephone, adresse, mutuelle)
//  - medecin    : medical only (allergies, antecedents, groupe_sanguin)
// Fields outside the caller's set are silently stripped.
const IDENTITY_FIELDS = [
  'nom', 'prenom', 'cin', 'date_naissance', 'sexe', 'telephone', 'adresse', 'mutuelle',
];
const MEDICAL_FIELDS = ['allergies', 'antecedents', 'groupe_sanguin'];
const ALL_UPDATABLE_FIELDS = [...IDENTITY_FIELDS, ...MEDICAL_FIELDS];

const FULL_COLUMNS =
  'id, user_id, cin, nom, prenom, date_naissance, sexe, telephone, adresse, groupe_sanguin, allergies, antecedents, mutuelle, created_at, updated_at';

// mysql2 returns DATE columns as Date objects; normalize to YYYY-MM-DD.
export function formatDateOnly(value) {
  if (!value) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  return String(value).slice(0, 10);
}

export function computeAge(dateNaissance) {
  const formatted = formatDateOnly(dateNaissance);
  if (!formatted) return null;
  const [y, m, d] = formatted.split('-').map(Number);
  const today = new Date();
  let age = today.getFullYear() - y;
  const birthdayPassed =
    today.getMonth() + 1 > m || (today.getMonth() + 1 === m && today.getDate() >= d);
  if (!birthdayPassed) age -= 1;
  return age;
}

function mapListRow(row) {
  return {
    id: row.id,
    nom: row.nom,
    prenom: row.prenom,
    cin: row.cin,
    date_naissance: formatDateOnly(row.date_naissance),
    sexe: row.sexe,
    telephone: row.telephone,
    groupe_sanguin: row.groupe_sanguin,
    mutuelle: row.mutuelle,
    has_account: Boolean(row.user_id),
    // Derived from the linked users row (actif | desactive | aucun).
    compte_statut: row.compte_statut ?? (row.user_id ? 'actif' : 'aucun'),
    // Most recent 'termine' rendez_vous date (YYYY-MM-DD) or null.
    derniere_visite: formatDateOnly(row.derniere_visite),
  };
}

// hideMedical=true (secretaire): allergies + antecedents are removed.
function mapFullRow(row, { hideMedical = false } = {}) {
  const patient = {
    id: row.id,
    user_id: row.user_id,
    cin: row.cin,
    nom: row.nom,
    prenom: row.prenom,
    date_naissance: formatDateOnly(row.date_naissance),
    age: computeAge(row.date_naissance),
    sexe: row.sexe,
    telephone: row.telephone,
    adresse: row.adresse,
    groupe_sanguin: row.groupe_sanguin,
    mutuelle: row.mutuelle,
    has_account: Boolean(row.user_id),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (!hideMedical) {
    patient.allergies = row.allergies;
    patient.antecedents = row.antecedents;
  }
  return patient;
}

async function getPatientRowOr404(id, executor = pool) {
  const [rows] = await executor.query(
    `SELECT ${FULL_COLUMNS} FROM patients WHERE id = ? LIMIT 1`,
    [id]
  );
  if (rows.length === 0) {
    throw new ApiError(404, 'Patient introuvable.');
  }
  return rows[0];
}

async function assertCinDisponible(cin, excludePatientId = null) {
  if (!cin) return;
  const [rows] = excludePatientId
    ? await pool.query('SELECT id FROM patients WHERE cin = ? AND id <> ? LIMIT 1', [cin, excludePatientId])
    : await pool.query('SELECT id FROM patients WHERE cin = ? LIMIT 1', [cin]);
  if (rows.length > 0) {
    throw new ApiError(409, 'Un patient avec ce CIN existe déjà.');
  }
}

const COMPTE_CASE =
  "CASE WHEN p.user_id IS NULL THEN 'aucun' WHEN u.actif = 1 THEN 'actif' ELSE 'desactive' END";

// Whitelisted ORDER BY clauses per sort key. 'age' ascending means
// youngest first (date_naissance DESC); nulls stay last on derniere_visite.
function orderByFor(tri, ordre) {
  const dir = ordre === 'desc' ? 'DESC' : 'ASC';
  switch (tri) {
    case 'age':
      return `ORDER BY p.date_naissance ${dir === 'DESC' ? 'ASC' : 'DESC'}, p.nom ASC, p.prenom ASC, p.id ASC`;
    case 'groupe_sanguin':
      return `ORDER BY p.groupe_sanguin ${dir}, p.nom ASC, p.prenom ASC, p.id ASC`;
    case 'derniere_visite':
      return `ORDER BY (derniere_visite IS NULL) ASC, derniere_visite ${dir}, p.nom ASC, p.prenom ASC, p.id ASC`;
    default: // 'nom'
      return `ORDER BY p.nom ${dir}, p.prenom ${dir}, p.id ASC`;
  }
}

// GET /api/patients - pagination + search (nom, prenom, cin, telephone)
// + optional groupe_sanguin / compte filters + whitelisted sorts.
// compte_statut is derived from the linked users row; derniere_visite is
// the most recent 'termine' rendez_vous (idx_rendez_vous_patient_date).
export async function listPatients({ page = 1, limit = 20, search, groupe_sanguin, compte, tri, ordre }) {
  const conditions = [];
  const values = [];

  if (search) {
    conditions.push(
      "(p.nom LIKE ? OR p.prenom LIKE ? OR CONCAT(p.prenom, ' ', p.nom) LIKE ? OR CONCAT(p.nom, ' ', p.prenom) LIKE ? OR p.cin LIKE ? OR p.telephone LIKE ?)"
    );
    const term = `%${search}%`;
    values.push(term, term, term, term, term, term);
  }
  if (groupe_sanguin) {
    conditions.push('p.groupe_sanguin = ?');
    values.push(groupe_sanguin);
  }
  if (compte) {
    conditions.push(`(${COMPTE_CASE}) = ?`);
    values.push(compte);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const from = 'FROM patients p LEFT JOIN users u ON u.id = p.user_id';

  const [countRows] = await pool.query(`SELECT COUNT(*) AS total ${from} ${where}`, values);
  const total = countRows[0].total;

  const offset = (page - 1) * limit;
  const [rows] = await pool.query(
    `SELECT p.id, p.nom, p.prenom, p.cin, p.date_naissance, p.sexe, p.telephone,
            p.groupe_sanguin, p.mutuelle, p.user_id,
            ${COMPTE_CASE} AS compte_statut,
            DATE_FORMAT((
              SELECT MAX(r.date_debut) FROM rendez_vous r
              WHERE r.patient_id = p.id AND r.statut = 'termine'
            ), '%Y-%m-%d') AS derniere_visite
     ${from} ${where} ${orderByFor(tri, ordre)} LIMIT ? OFFSET ?`,
    [...values, limit, offset]
  );

  return {
    patients: rows.map(mapListRow),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

// POST /api/patients - created WITHOUT an account (user_id forced NULL).
export async function createPatient(data) {
  await assertCinDisponible(data.cin);

  try {
    const [result] = await pool.query(
      `INSERT INTO patients
         (user_id, cin, nom, prenom, date_naissance, sexe, telephone, adresse, groupe_sanguin, allergies, antecedents, mutuelle)
       VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        data.cin ?? null,
        data.nom,
        data.prenom,
        data.date_naissance ?? null,
        data.sexe ?? null,
        data.telephone,
        data.adresse ?? null,
        data.groupe_sanguin ?? null,
        data.allergies ?? null,
        data.antecedents ?? null,
        data.mutuelle ?? null,
      ]
    );
    const row = await getPatientRowOr404(result.insertId);
    return mapFullRow(row, { hideMedical: false });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(409, 'Un patient avec ce CIN existe déjà.');
    }
    throw error;
  }
}

// Shared: consultation history, most recent first.
// secretaire (hideMedical) does not receive medical fields.
async function getConsultationsForPatient(patientId, hideMedical) {
  const [rows] = await pool.query(
    `SELECT
       c.id,
       c.rendez_vous_id,
       c.medecin_id,
       CONCAT(u.prenom, ' ', u.nom) AS medecin,
       u.nom AS medecin_nom,
       u.prenom AS medecin_prenom,
       s.nom AS specialite,
       c.date_consultation,
       c.symptomes,
       c.diagnostic,
       c.traitement,
       c.tension,
       c.poids_kg,
       c.taille_cm,
       c.temperature,
       c.notes,
       EXISTS (SELECT 1 FROM ordonnances o WHERE o.consultation_id = c.id) AS has_ordonnance
     FROM consultations c
     INNER JOIN medecins m ON m.id = c.medecin_id
     INNER JOIN users u ON u.id = m.user_id
     LEFT JOIN specialites s ON s.id = m.specialite_id
     WHERE c.patient_id = ?
     ORDER BY c.date_consultation DESC, c.id DESC`,
    [patientId]
  );

  return rows.map((row) => {
    const consultation = {
      id: row.id,
      rendez_vous_id: row.rendez_vous_id,
      medecin_id: row.medecin_id,
      medecin: row.medecin,
      medecin_nom: row.medecin_nom,
      medecin_prenom: row.medecin_prenom,
      specialite: row.specialite,
      date_consultation: row.date_consultation,
      has_ordonnance: Boolean(row.has_ordonnance),
    };
    if (!hideMedical) {
      consultation.symptomes = row.symptomes;
      consultation.diagnostic = row.diagnostic;
      consultation.traitement = row.traitement;
      consultation.tension = row.tension;
      consultation.poids_kg = row.poids_kg === null ? null : Number(row.poids_kg);
      consultation.taille_cm = row.taille_cm === null ? null : Number(row.taille_cm);
      consultation.temperature = row.temperature === null ? null : Number(row.temperature);
      consultation.notes = row.notes;
    }
    return consultation;
  });
}

async function getUpcomingRendezVous(patientId) {
  const [rows] = await pool.query(
    `SELECT
       r.id,
       r.medecin_id,
       CONCAT(u.prenom, ' ', u.nom) AS medecin,
       s.nom AS specialite,
       r.date_debut,
       r.date_fin,
       r.statut,
       r.motif
     FROM rendez_vous r
     INNER JOIN medecins m ON m.id = r.medecin_id
     INNER JOIN users u ON u.id = m.user_id
     LEFT JOIN specialites s ON s.id = m.specialite_id
     WHERE r.patient_id = ? AND r.date_debut >= NOW() AND r.statut <> 'annule'
     ORDER BY r.date_debut ASC`,
    [patientId]
  );
  return rows;
}

// GET /api/patients/:id - full profile (+age) + history + upcoming RDV.
// viewerRole 'secretaire' hides medical content.
export async function getPatientDetail(patientId, viewerRole) {
  const row = await getPatientRowOr404(patientId);
  const hideMedical = viewerRole === 'secretaire';

  const patient = mapFullRow(row, { hideMedical });
  const consultations = await getConsultationsForPatient(patientId, hideMedical);
  const upcoming = await getUpcomingRendezVous(patientId);

  return {
    patient,
    consultations,
    rendez_vous: upcoming,
    upcoming_rendez_vous: upcoming,
  };
}

// PUT /api/patients/:id - fields filtered by role (service-level strip).
// Returns the updated profile as seen by the caller's role.
export async function updatePatient(patientId, data, viewerRole) {
  await getPatientRowOr404(patientId);

  const allowed =
    viewerRole === 'admin'
      ? ALL_UPDATABLE_FIELDS
      : viewerRole === 'medecin'
        ? MEDICAL_FIELDS
        : IDENTITY_FIELDS; // secretaire

  const sets = [];
  const values = [];
  for (const field of ALL_UPDATABLE_FIELDS) {
    if (data[field] !== undefined && allowed.includes(field)) {
      sets.push(`${field} = ?`);
      values.push(data[field]);
    }
  }

  // Everything sent was stripped for this role: return unchanged profile.
  if (sets.length === 0) {
    return (await getPatientDetail(patientId, viewerRole)).patient;
  }

  if (data.cin !== undefined && allowed.includes('cin')) {
    await assertCinDisponible(data.cin, patientId);
  }

  try {
    await pool.query(
      `UPDATE patients SET ${sets.join(', ')} WHERE id = ?`,
      [...values, patientId]
    );
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(409, 'Un patient avec ce CIN existe déjà.');
    }
    throw error;
  }

  return (await getPatientDetail(patientId, viewerRole)).patient;
}

// PATCH /api/patients/:id/lier-compte (admin only, route-level).
export async function linkAccountToPatient(patientId, userId) {
  const patient = await getPatientRowOr404(patientId);

  if (patient.user_id) {
    throw new ApiError(409, 'Ce patient a déjà un compte lié.');
  }

  const [userRows] = await pool.query(
    'SELECT id, role FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  if (userRows.length === 0) {
    throw new ApiError(404, 'Utilisateur introuvable.');
  }
  if (userRows[0].role !== 'patient') {
    throw new ApiError(400, "Seul un utilisateur avec le rôle 'patient' peut être lié à un patient.");
  }

  const [linkedRows] = await pool.query(
    'SELECT id FROM patients WHERE user_id = ? LIMIT 1',
    [userId]
  );
  if (linkedRows.length > 0) {
    throw new ApiError(409, 'Ce compte patient est déjà lié à un autre dossier patient.');
  }

  try {
    await pool.query('UPDATE patients SET user_id = ? WHERE id = ?', [userId, patientId]);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(409, 'Ce patient ou ce compte est déjà lié.');
    }
    throw error;
  }

  const updated = await getPatientRowOr404(patientId);
  return mapFullRow(updated, { hideMedical: false });
}

// --- Patient self-service ---------------------------------------------------

export async function getPatientDossier(patientId) {
  const row = await getPatientRowOr404(patientId);
  const patient = mapFullRow(row, { hideMedical: false });
  const consultations = await getConsultationsForPatient(patientId, false);
  const upcoming = await getUpcomingRendezVous(patientId);

  const [ordonnanceRows] = await pool.query(
    `SELECT o.id, o.numero, o.date_ordonnance, o.consultation_id
     FROM ordonnances o
     INNER JOIN consultations c ON c.id = o.consultation_id
     WHERE c.patient_id = ?
     ORDER BY o.date_ordonnance DESC, o.id DESC`,
    [patientId]
  );

  return {
    patient,
    consultations,
    ordonnances: ordonnanceRows,
    rendez_vous: upcoming,
    upcoming_rendez_vous: upcoming,
  };
}

// GET /api/me/accueil — patient home in ONE request. Scoped to the token's
// patient_id by the caller (controller). NO medical text is selected here
// (no diagnostic/symptomes/traitement/notes/constantes); that stays in
// /me/dossier. Solde uses the shared SOLDE_PAID_SQL fragment (same formula
// as /consultations/:id/solde and /paiements/a-encaisser), prochain créneau
// uses the shared getProchainCreneauLibreByMedecin slot generation (same as
// /medecins/:id/creneaux), and peut_annuler reuses canPatientCancel (same
// >2h rule as the cancel endpoint).
export async function getPatientAccueil(patientId) {
  const now = nowLocalString();

  const [
    prochainRows,
    prochainCountRows,
    derniereVisiteRows,
    ordonnanceRows,
    ordonnanceCountRows,
    consultationRows,
    consultationCountRows,
    soldeListeRows,
    soldeAggRows,
    habituelRows,
    ficheRows,
  ] = await Promise.all([
    pool.query(
      `SELECT
         r.id,
         DATE_FORMAT(r.date_debut, '%Y-%m-%dT%T') AS date_debut,
         DATE_FORMAT(r.date_fin, '%Y-%m-%dT%T') AS date_fin,
         r.statut,
         r.motif,
         m.id AS medecin_id,
         mu.nom AS medecin_nom,
         mu.prenom AS medecin_prenom,
         s.nom AS specialite,
         m.tarif_consultation
       FROM rendez_vous r
       INNER JOIN medecins m ON m.id = r.medecin_id
       INNER JOIN users mu ON mu.id = m.user_id
       LEFT JOIN specialites s ON s.id = m.specialite_id
       WHERE r.patient_id = ? AND r.statut IN ('en_attente', 'confirme') AND r.date_debut >= ?
       ORDER BY r.date_debut ASC, r.id ASC
       LIMIT 1`,
      [patientId, now]
    ),
    pool.query(
      `SELECT COUNT(*) AS total FROM rendez_vous
       WHERE patient_id = ? AND statut IN ('en_attente', 'confirme') AND date_debut >= ?`,
      [patientId, now]
    ),
    pool.query(
      `SELECT
         DATE_FORMAT(c.date_consultation, '%Y-%m-%dT%T') AS date_consultation,
         mu.nom AS medecin_nom,
         mu.prenom AS medecin_prenom,
         s.nom AS specialite
       FROM consultations c
       INNER JOIN medecins m ON m.id = c.medecin_id
       INNER JOIN users mu ON mu.id = m.user_id
       LEFT JOIN specialites s ON s.id = m.specialite_id
       WHERE c.patient_id = ?
       ORDER BY c.date_consultation DESC, c.id DESC
       LIMIT 1`,
      [patientId]
    ),
    pool.query(
      `SELECT
         o.id,
         o.numero,
         DATE_FORMAT(o.date_ordonnance, '%Y-%m-%dT%T') AS date_ordonnance,
         mu.nom AS medecin_nom,
         mu.prenom AS medecin_prenom,
         s.nom AS specialite,
         (SELECT COUNT(*) FROM ordonnance_lignes ol WHERE ol.ordonnance_id = o.id) AS nb_medicaments
       FROM ordonnances o
       INNER JOIN consultations c ON c.id = o.consultation_id
       INNER JOIN medecins m ON m.id = c.medecin_id
       INNER JOIN users mu ON mu.id = m.user_id
       LEFT JOIN specialites s ON s.id = m.specialite_id
       WHERE c.patient_id = ?
       ORDER BY o.date_ordonnance DESC, o.id DESC
       LIMIT 3`,
      [patientId]
    ),
    pool.query(
      `SELECT COUNT(*) AS total
       FROM ordonnances o
       INNER JOIN consultations c ON c.id = o.consultation_id
       WHERE c.patient_id = ?`,
      [patientId]
    ),
    pool.query(
      `SELECT
         c.id,
         DATE_FORMAT(c.date_consultation, '%Y-%m-%dT%T') AS date_consultation,
         mu.nom AS medecin_nom,
         mu.prenom AS medecin_prenom,
         s.nom AS specialite,
         EXISTS (SELECT 1 FROM ordonnances o WHERE o.consultation_id = c.id) AS has_ordonnance
       FROM consultations c
       INNER JOIN medecins m ON m.id = c.medecin_id
       INNER JOIN users mu ON mu.id = m.user_id
       LEFT JOIN specialites s ON s.id = m.specialite_id
       WHERE c.patient_id = ?
       ORDER BY c.date_consultation DESC, c.id DESC
       LIMIT 3`,
      [patientId]
    ),
    pool.query('SELECT COUNT(*) AS total FROM consultations WHERE patient_id = ?', [patientId]),
    pool.query(
      `SELECT * FROM (
         SELECT
           c.id AS consultation_id,
           DATE_FORMAT(c.date_consultation, '%Y-%m-%dT%T') AS date_consultation,
           mu.nom AS medecin_nom,
           mu.prenom AS medecin_prenom,
           m.tarif_consultation AS tarif,
           ${SOLDE_PAID_SQL} AS total_paye
         FROM consultations c
         INNER JOIN medecins m ON m.id = c.medecin_id
         INNER JOIN users mu ON mu.id = m.user_id
         WHERE c.patient_id = ?
       ) sub
       WHERE (sub.tarif - sub.total_paye) > 0
       ORDER BY sub.date_consultation ASC, sub.consultation_id ASC
       LIMIT 3`,
      [patientId]
    ),
    pool.query(
      `SELECT COUNT(*) AS nb, COALESCE(SUM(sub.tarif - sub.total_paye), 0) AS reste_total FROM (
         SELECT
           m.tarif_consultation AS tarif,
           ${SOLDE_PAID_SQL} AS total_paye
         FROM consultations c
         INNER JOIN medecins m ON m.id = c.medecin_id
         WHERE c.patient_id = ?
       ) sub
       WHERE (sub.tarif - sub.total_paye) > 0`,
      [patientId]
    ),
    pool.query(
      `SELECT
         m.id AS medecin_id,
         mu.nom AS medecin_nom,
         mu.prenom AS medecin_prenom,
         s.nom AS specialite
       FROM consultations c
       INNER JOIN medecins m ON m.id = c.medecin_id
       INNER JOIN users mu ON mu.id = m.user_id
       LEFT JOIN specialites s ON s.id = m.specialite_id
       WHERE c.patient_id = ? AND mu.actif = 1
       GROUP BY m.id, mu.nom, mu.prenom, s.nom
       ORDER BY MAX(c.date_consultation) DESC, m.id ASC
       LIMIT 3`,
      [patientId]
    ),
    pool.query(
      'SELECT groupe_sanguin, allergies, mutuelle, telephone, adresse FROM patients WHERE id = ? LIMIT 1',
      [patientId]
    ),
  ]);

  const prochainRow = prochainRows[0][0] ?? null;
  const prochain_rdv = prochainRow
    ? {
        id: prochainRow.id,
        date_debut: prochainRow.date_debut,
        date_fin: prochainRow.date_fin,
        statut: prochainRow.statut,
        motif: prochainRow.motif,
        medecin: {
          id: prochainRow.medecin_id,
          nom: prochainRow.medecin_nom,
          prenom: prochainRow.medecin_prenom,
          specialite: prochainRow.specialite ?? null,
          tarif_consultation: toMoney(prochainRow.tarif_consultation),
        },
        peut_annuler: canPatientCancel(prochainRow.date_debut),
      }
    : null;

  const derniereRow = derniereVisiteRows[0][0] ?? null;
  const derniere_visite = derniereRow
    ? {
        date: derniereRow.date_consultation,
        medecin: {
          nom: derniereRow.medecin_nom,
          prenom: derniereRow.medecin_prenom,
          specialite: derniereRow.specialite ?? null,
        },
      }
    : null;

  const ordonnances_recentes = {
    ordonnances: ordonnanceRows[0].map((row) => ({
      id: row.id,
      numero: row.numero,
      date_ordonnance: row.date_ordonnance,
      medecin: {
        nom: row.medecin_nom,
        prenom: row.medecin_prenom,
        specialite: row.specialite ?? null,
      },
      nb_medicaments: Number(row.nb_medicaments || 0),
    })),
    total: Number(ordonnanceCountRows[0][0]?.total || 0),
  };

  const consultations_recentes = {
    consultations: consultationRows[0].map((row) => ({
      id: row.id,
      date_consultation: row.date_consultation,
      medecin: {
        nom: row.medecin_nom,
        prenom: row.medecin_prenom,
        specialite: row.specialite ?? null,
      },
      has_ordonnance: Boolean(row.has_ordonnance),
    })),
    total: Number(consultationCountRows[0][0]?.total || 0),
  };

  const soldeAgg = soldeAggRows[0][0] || {};
  const solde = {
    reste_total: toMoney(soldeAgg.reste_total),
    nb_dossiers: Number(soldeAgg.nb || 0),
    liste: soldeListeRows[0].map((row) => ({
      consultation_id: row.consultation_id,
      date_consultation: row.date_consultation,
      medecin: { nom: row.medecin_nom, prenom: row.medecin_prenom },
      reste_a_payer: toMoney(Number(row.tarif) - Number(row.total_paye)),
    })),
  };

  const habituelIds = habituelRows[0].map((row) => row.medecin_id);
  const prochainByMedecin = await getProchainCreneauLibreByMedecin(habituelIds, 14);
  const medecins_habituels = habituelRows[0].map((row) => ({
    id: row.medecin_id,
    nom: row.medecin_nom,
    prenom: row.medecin_prenom,
    specialite: row.specialite ?? null,
    prochain_creneau_libre: prochainByMedecin.get(row.medecin_id) ?? null,
  }));

  const fiche = ficheRows[0][0] ?? {};
  const isMissing = (v) => v === null || v === undefined || String(v).trim() === '';
  const champs_manquants = ['telephone', 'adresse', 'mutuelle'].filter((field) => isMissing(fiche[field]));
  const fiche_sante = {
    groupe_sanguin: fiche.groupe_sanguin ?? null,
    allergies: fiche.allergies ?? null,
    mutuelle: fiche.mutuelle ?? null,
    champs_manquants,
  };

  return {
    prochain_rdv,
    rdv_a_venir: Number(prochainCountRows[0][0]?.total || 0),
    derniere_visite,
    ordonnances_recentes,
    consultations_recentes,
    solde,
    medecins_habituels,
    fiche_sante,
  };
}

// PUT /api/me/profile: telephone / adresse / mutuelle on the patient row
// (telephone also mirrored to the users row when an account exists).
export async function updateOwnPatientProfile(patientId, userId, data) {
  await getPatientRowOr404(patientId);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const sets = [];
    const values = [];
    for (const field of ['telephone', 'adresse', 'mutuelle']) {
      if (data[field] !== undefined) {
        sets.push(`${field} = ?`);
        values.push(data[field]);
      }
    }
    await connection.query(
      `UPDATE patients SET ${sets.join(', ')} WHERE id = ?`,
      [...values, patientId]
    );

    if (data.telephone !== undefined && userId) {
      await connection.query('UPDATE users SET telephone = ? WHERE id = ?', [data.telephone, userId]);
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  const updated = await getPatientRowOr404(patientId);
  return mapFullRow(updated, { hideMedical: false });
}
