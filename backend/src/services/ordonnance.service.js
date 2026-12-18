import { pool } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { formatDateOnly, computeAge } from './patient.service.js';

// ---------------------------------------------------------------------------
// Row fetching / mapping
// ---------------------------------------------------------------------------

const ORDONNANCE_SELECT = `
  SELECT
    o.id,
    o.numero,
    o.consultation_id,
    c.patient_id,
    c.medecin_id,
    DATE_FORMAT(o.date_ordonnance, '%Y-%m-%dT%T') AS date_ordonnance,
    o.remarques,
    DATE_FORMAT(o.created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall,
    o.created_at,
    o.updated_at,
    m.user_id AS medecin_user_id,
    mu.nom AS medecin_nom,
    mu.prenom AS medecin_prenom,
    mu.telephone AS medecin_telephone,
    s.nom AS specialite,
    m.numero_ordre,
    p.cin,
    p.date_naissance,
    COALESCE(pu.nom, p.nom) AS patient_nom,
    COALESCE(pu.prenom, p.prenom) AS patient_prenom,
    COALESCE(pu.telephone, p.telephone) AS patient_telephone
  FROM ordonnances o
  INNER JOIN consultations c ON c.id = o.consultation_id
  INNER JOIN medecins m ON m.id = c.medecin_id
  INNER JOIN users mu ON mu.id = m.user_id
  LEFT JOIN specialites s ON s.id = m.specialite_id
  INNER JOIN patients p ON p.id = c.patient_id
  LEFT JOIN users pu ON pu.id = p.user_id
`;

function mapOrdonnance(row, lignes) {
  const ordonnance = {
    id: row.id,
    numero: row.numero,
    consultation_id: row.consultation_id,
    date_ordonnance: row.date_ordonnance,
    remarques: row.remarques,
    created_at: row.created_at,
    updated_at: row.updated_at,
    medecin: {
      id: row.medecin_id,
      nom: row.medecin_nom,
      prenom: row.medecin_prenom,
      specialite: row.specialite,
      numero_ordre: row.numero_ordre,
      telephone: row.medecin_telephone,
    },
    specialite: row.specialite,
    numero_ordre: row.numero_ordre,
    patient: {
      id: row.patient_id,
      nom: row.patient_nom,
      prenom: row.patient_prenom,
      cin: row.cin,
      date_naissance: formatDateOnly(row.date_naissance),
      age: computeAge(row.date_naissance),
      telephone: row.patient_telephone,
    },
  };
  if (lignes) {
    ordonnance.lignes = lignes;
  }
  return ordonnance;
}

async function fetchLignes(ordonnanceId, executor = pool) {
  const [rows] = await executor.query(
    'SELECT id, ordonnance_id, medicament, dosage, frequence, duree, instructions FROM ordonnance_lignes WHERE ordonnance_id = ? ORDER BY id ASC',
    [ordonnanceId]
  );
  return rows;
}

// Internal: returns { row, lignes } without access checks (callers check).
async function fetchOrdonnanceOr404(id, executor = pool) {
  const [rows] = await executor.query(`${ORDONNANCE_SELECT} WHERE o.id = ? LIMIT 1`, [id]);
  if (rows.length === 0) {
    throw new ApiError(404, 'Ordonnance introuvable.');
  }
  return rows[0];
}

// Used by consultation.service to embed the ordonnance in a consultation.
export async function getOrdonnanceWithLinesByConsultationId(consultationId, executor = pool) {
  const [rows] = await executor.query(
    `${ORDONNANCE_SELECT} WHERE o.consultation_id = ? LIMIT 1`,
    [consultationId]
  );
  if (rows.length === 0) return null;
  const lignes = await fetchLignes(rows[0].id, executor);
  return mapOrdonnance(rows[0], lignes);
}

async function fetchConsultationOr404(consultationId, executor = pool) {
  const [rows] = await executor.query(
    "SELECT id, patient_id, medecin_id, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall FROM consultations WHERE id = ? LIMIT 1",
    [consultationId]
  );
  if (rows.length === 0) {
    throw new ApiError(404, 'Consultation introuvable.');
  }
  return rows[0];
}

function assertConcernedMedecin(consultation, viewer) {
  if (consultation.medecin_id !== viewer.medecinId) {
    throw new ApiError(403, 'Accès refusé : cette consultation ne concerne pas ce médecin.');
  }
}

// viewer: { role, userId, patientId, medecinId }
function assertCanViewOrdonnance(row, viewer) {
  if (viewer.role === 'medecin' && row.medecin_id !== viewer.medecinId) {
    throw new ApiError(403, 'Accès refusé : cette ordonnance ne concerne pas ce médecin.');
  }
  if (viewer.role === 'patient' && row.patient_id !== viewer.patientId) {
    throw new ApiError(403, 'Accès refusé : cette ordonnance ne vous concerne pas.');
  }
}

function assertWithin24Hours(createdAtWall, entityLabel) {
  const created = new Date(String(createdAtWall).replace(' ', 'T'));
  if (Date.now() - created.getTime() > 24 * 60 * 60 * 1000) {
    throw new ApiError(403, `Délai dépassé : modification impossible plus de 24 heures après la création de ${entityLabel}.`);
  }
}

// ---------------------------------------------------------------------------
// Create - numero generated inside the transaction from the inserted id
// (insert with a temporary numero, update to ORD-YYYY-NNNNNN, insert lines,
// commit). Ids are unique, so numeros can never collide under concurrency.
// ---------------------------------------------------------------------------

async function attemptCreateOrdonnance(consultationId, data, viewer) {
  const connection = await pool.getConnection();
  let ordonnanceId;
  try {
    await connection.beginTransaction();

    // Lock the consultation row: serializes creations for this consultation.
    const consultation = await fetchConsultationOr404(consultationId, connection);
    // Re-read with FOR UPDATE semantics on the consultation row itself:
    const [locked] = await connection.query(
      'SELECT id FROM consultations WHERE id = ? FOR UPDATE',
      [consultationId]
    );
    if (locked.length === 0) {
      throw new ApiError(404, 'Consultation introuvable.');
    }
    assertConcernedMedecin(consultation, viewer);

    const [existing] = await connection.query(
      'SELECT id FROM ordonnances WHERE consultation_id = ? FOR UPDATE',
      [consultationId]
    );
    if (existing.length > 0) {
      throw new ApiError(409, 'Une ordonnance existe déjà pour cette consultation.');
    }

    const [result] = await connection.query(
      'INSERT INTO ordonnances (numero, consultation_id, remarques) VALUES (?, ?, ?)',
      [`TMP-${consultationId}-${Date.now()}`, consultationId, data.remarques ?? null]
    );
    ordonnanceId = result.insertId;

    const numero = `ORD-${new Date().getFullYear()}-${String(ordonnanceId).padStart(6, '0')}`;
    await connection.query('UPDATE ordonnances SET numero = ? WHERE id = ?', [numero, ordonnanceId]);

    for (const ligne of data.lignes) {
      await connection.query(
        'INSERT INTO ordonnance_lignes (ordonnance_id, medicament, dosage, frequence, duree, instructions) VALUES (?, ?, ?, ?, ?, ?)',
        [
          ordonnanceId,
          ligne.medicament,
          ligne.dosage ?? null,
          ligne.frequence ?? null,
          ligne.duree ?? null,
          ligne.instructions ?? null,
        ]
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(409, 'Une ordonnance existe déjà pour cette consultation.');
    }
    throw error;
  } finally {
    connection.release();
  }

  return getOrdonnanceDetail(ordonnanceId, viewer);
}

// Retry-on-deadlock wrapper: under heavy concurrency InnoDB may pick a
// victim transaction; retrying the whole creation is safe (rolled back).
export async function createOrdonnance(consultationId, data, viewer) {
  const RETRYABLE = new Set(['ER_LOCK_DEADLOCK', 'ER_LOCK_WAIT_TIMEOUT']);
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      return await attemptCreateOrdonnance(consultationId, data, viewer);
    } catch (error) {
      lastError = error;
      if (!RETRYABLE.has(error.code) || attempt === 3) throw error;
      await new Promise((r) => setTimeout(r, 60 * attempt));
    }
  }
  throw lastError;
}

// ---------------------------------------------------------------------------
// Read
// ---------------------------------------------------------------------------

export async function getOrdonnanceDetail(id, viewer) {
  const row = await fetchOrdonnanceOr404(id);
  assertCanViewOrdonnance(row, viewer);
  const lignes = await fetchLignes(id);
  return mapOrdonnance(row, lignes);
}

export async function listOrdonnances({ page = 1, limit = 20, patient_id }, viewer) {
  const conditions = [];
  const values = [];

  if (viewer.role === 'medecin') {
    conditions.push('c.medecin_id = ?');
    values.push(viewer.medecinId);
  } else if (viewer.role === 'patient') {
    if (!viewer.patientId) {
      throw new ApiError(404, 'Aucun dossier patient lié à ce compte.');
    }
    conditions.push('c.patient_id = ?');
    values.push(viewer.patientId);
  }

  if (patient_id !== undefined && viewer.role !== 'patient') {
    conditions.push('c.patient_id = ?');
    values.push(patient_id);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM ordonnances o INNER JOIN consultations c ON c.id = o.consultation_id ${where}`,
    values
  );
  const total = countRows[0].total;

  const offset = (page - 1) * limit;
  const [rows] = await pool.query(
    `${ORDONNANCE_SELECT} ${where} ORDER BY o.date_ordonnance DESC, o.id DESC LIMIT ? OFFSET ?`,
    [...values, limit, offset]
  );

  return {
    ordonnances: rows.map((row) => mapOrdonnance(row, null)),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

// ---------------------------------------------------------------------------
// Update (concerned medecin, within 24h): replace remarques + lines atomically
// ---------------------------------------------------------------------------

export async function updateOrdonnance(id, data, viewer) {
  const before = await fetchOrdonnanceOr404(id);
  assertConcernedMedecin(before, viewer);
  assertWithin24Hours(before.created_at_wall, "l'ordonnance");

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [locked] = await connection.query(
      `${ORDONNANCE_SELECT} WHERE o.id = ? FOR UPDATE`,
      [id]
    );
    if (locked.length === 0) {
      throw new ApiError(404, 'Ordonnance introuvable.');
    }
    assertConcernedMedecin(locked[0], viewer);
    assertWithin24Hours(locked[0].created_at_wall, "l'ordonnance");

    await connection.query('UPDATE ordonnances SET remarques = ? WHERE id = ?', [
      data.remarques ?? null,
      id,
    ]);
    await connection.query('DELETE FROM ordonnance_lignes WHERE ordonnance_id = ?', [id]);

    for (const ligne of data.lignes) {
      await connection.query(
        'INSERT INTO ordonnance_lignes (ordonnance_id, medicament, dosage, frequence, duree, instructions) VALUES (?, ?, ?, ?, ?, ?)',
        [
          id,
          ligne.medicament,
          ligne.dosage ?? null,
          ligne.frequence ?? null,
          ligne.duree ?? null,
          ligne.instructions ?? null,
        ]
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return getOrdonnanceDetail(id, viewer);
}
