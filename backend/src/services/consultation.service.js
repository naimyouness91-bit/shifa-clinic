import { pool } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { parseAppointmentDateTime } from '../utils/datetime.js';
import { getOrdonnanceWithLinesByConsultationId } from './ordonnance.service.js';
import { SOLDE_PAID_SQL, statutPaiementFor, toMoney } from './paiement.service.js';

const CONSULTATION_COLUMNS = `
    c.id,
    c.rendez_vous_id,
    c.patient_id,
    COALESCE(pu.nom, p.nom) AS patient_nom,
    COALESCE(pu.prenom, p.prenom) AS patient_prenom,
    DATE_FORMAT(p.date_naissance, '%Y-%m-%d') AS patient_date_naissance,
    p.groupe_sanguin AS patient_groupe_sanguin,
    p.allergies AS patient_allergies,
    c.medecin_id,
    CONCAT(mu.prenom, ' ', mu.nom) AS medecin_nom,
    mu.nom AS medecin_lastname,
    mu.prenom AS medecin_firstname,
    s.nom AS specialite,
    DATE_FORMAT(c.date_consultation, '%Y-%m-%dT%T') AS date_consultation,
    c.symptomes,
    c.diagnostic,
    c.traitement,
    c.tension,
    c.poids_kg,
    c.taille_cm,
    c.temperature,
    c.notes,
    DATE_FORMAT(c.created_at, '%Y-%m-%d %H:%i:%s') AS created_at_wall,
    c.created_at,
    c.updated_at,
    EXISTS (SELECT 1 FROM ordonnances o WHERE o.consultation_id = c.id) AS has_ordonnance`;

const CONSULTATION_FROM = `
  FROM consultations c
  INNER JOIN patients p ON p.id = c.patient_id
  LEFT JOIN users pu ON pu.id = p.user_id
  INNER JOIN medecins m ON m.id = c.medecin_id
  INNER JOIN users mu ON mu.id = m.user_id
  LEFT JOIN specialites s ON s.id = m.specialite_id
`;

const CONSULTATION_SELECT = `SELECT ${CONSULTATION_COLUMNS} ${CONSULTATION_FROM}`;

// Admin list only: ordonnance reference + solde (shared SQL fragment).
const ADMIN_CONSULTATION_SELECT = `
  SELECT ${CONSULTATION_COLUMNS},
    m.tarif_consultation AS tarif,
    ${SOLDE_PAID_SQL} AS total_paye,
    (SELECT o.id FROM ordonnances o WHERE o.consultation_id = c.id ORDER BY o.id ASC LIMIT 1) AS ordonnance_id,
    (SELECT o.numero FROM ordonnances o WHERE o.consultation_id = c.id ORDER BY o.id ASC LIMIT 1) AS ordonnance_numero
  ${CONSULTATION_FROM}`;

function mapConsultation(row, ordonnance, { includePayment = false } = {}) {
  const consultation = {
    id: row.id,
    rendez_vous_id: row.rendez_vous_id,
    patient_id: row.patient_id,
    patient_nom: `${row.patient_prenom} ${row.patient_nom}`,
    patient: {
      id: row.patient_id,
      nom: row.patient_nom,
      prenom: row.patient_prenom,
      date_naissance: row.patient_date_naissance ?? null,
      groupe_sanguin: row.patient_groupe_sanguin ?? null,
      allergies: row.patient_allergies ?? null,
    },
    medecin_id: row.medecin_id,
    medecin_nom: row.medecin_nom,
    medecin: { id: row.medecin_id, nom: row.medecin_lastname, prenom: row.medecin_firstname },
    specialite: row.specialite,
    date_consultation: row.date_consultation,
    symptomes: row.symptomes,
    diagnostic: row.diagnostic,
    traitement: row.traitement,
    tension: row.tension,
    poids_kg: row.poids_kg === null ? null : Number(row.poids_kg),
    taille_cm: row.taille_cm === null ? null : Number(row.taille_cm),
    temperature: row.temperature === null ? null : Number(row.temperature),
    notes: row.notes,
    has_ordonnance: Boolean(row.has_ordonnance),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (ordonnance !== undefined) {
    consultation.ordonnance = ordonnance;
  }
  if (includePayment) {
    const tarif = toMoney(row.tarif);
    const totalPaye = toMoney(row.total_paye);
    consultation.ordonnance_id = row.ordonnance_id === null || row.ordonnance_id === undefined ? null : Number(row.ordonnance_id);
    consultation.ordonnance_numero = row.ordonnance_numero ?? null;
    consultation.tarif = tarif;
    consultation.total_paye = totalPaye;
    consultation.reste_a_payer = toMoney(tarif - totalPaye);
    consultation.statut_paiement = statutPaiementFor(tarif, totalPaye);
  }
  return consultation;
}

async function fetchConsultationRowOr404(id, executor = pool) {
  const [rows] = await executor.query(`${CONSULTATION_SELECT} WHERE c.id = ? LIMIT 1`, [id]);
  if (rows.length === 0) {
    throw new ApiError(404, 'Consultation introuvable.');
  }
  return rows[0];
}

// viewer: { role, userId, patientId, medecinId }
function assertCanViewConsultation(row, viewer) {
  if (viewer.role === 'medecin' && row.medecin_id !== viewer.medecinId) {
    throw new ApiError(403, 'Accès refusé : cette consultation ne concerne pas ce médecin.');
  }
  if (viewer.role === 'patient' && row.patient_id !== viewer.patientId) {
    throw new ApiError(403, 'Accès refusé : cette consultation ne vous concerne pas.');
  }
  // admin passes; secretaire is excluded at route level (403 by authorize)
}

// POST /api/consultations (medecin only): insert + RDV -> 'termine', atomically.
export async function createConsultation(data, viewer) {
  const connection = await pool.getConnection();
  let consultationId;
  try {
    await connection.beginTransaction();

    // Lock the rendez_vous row: serializes double-creation attempts.
    const [rdvRows] = await connection.query(
      'SELECT id, patient_id, medecin_id, statut FROM rendez_vous WHERE id = ? FOR UPDATE',
      [data.rendez_vous_id]
    );
    if (rdvRows.length === 0) {
      throw new ApiError(404, 'Rendez-vous introuvable.');
    }
    const rdv = rdvRows[0];

    if (rdv.medecin_id !== viewer.medecinId) {
      throw new ApiError(403, 'Accès refusé : ce rendez-vous ne concerne pas ce médecin.');
    }

    const [existing] = await connection.query(
      'SELECT id FROM consultations WHERE rendez_vous_id = ? FOR UPDATE',
      [data.rendez_vous_id]
    );
    if (existing.length > 0) {
      throw new ApiError(409, 'Une consultation existe déjà pour ce rendez-vous.');
    }

    if (rdv.statut !== 'confirme') {
      throw new ApiError(400, "Le rendez-vous doit être au statut 'confirme' pour créer une consultation.");
    }

    const [result] = await connection.query(
      `INSERT INTO consultations
         (rendez_vous_id, patient_id, medecin_id, symptomes, diagnostic, traitement, tension, poids_kg, taille_cm, temperature, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        rdv.id,
        rdv.patient_id,
        rdv.medecin_id,
        data.symptomes ?? null,
        data.diagnostic ?? null,
        data.traitement ?? null,
        data.tension ?? null,
        data.poids_kg ?? null,
        data.taille_cm ?? null,
        data.temperature ?? null,
        data.notes ?? null,
      ]
    );
    consultationId = result.insertId;

    await connection.query("UPDATE rendez_vous SET statut = 'termine' WHERE id = ?", [rdv.id]);

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(409, 'Une consultation existe déjà pour ce rendez-vous.');
    }
    throw error;
  } finally {
    connection.release();
  }

  return getConsultationDetail(consultationId, viewer);
}

export async function getConsultationDetail(id, viewer) {
  const row = await fetchConsultationRowOr404(id);
  assertCanViewConsultation(row, viewer);
  const ordonnance = await getOrdonnanceWithLinesByConsultationId(id);
  return mapConsultation(row, ordonnance);
}

// PUT (concerned medecin only, within 24h of creation).
export async function updateConsultation(id, data, viewer) {
  const before = await fetchConsultationRowOr404(id);
  if (before.medecin_id !== viewer.medecinId) {
    throw new ApiError(403, 'Accès refusé : cette consultation ne concerne pas ce médecin.');
  }

  const created = new Date(String(before.created_at_wall).replace(' ', 'T'));
  if (Date.now() - created.getTime() > 24 * 60 * 60 * 1000) {
    throw new ApiError(403, 'Délai dépassé : modification impossible plus de 24 heures après la création.');
  }

  const allowedFields = [
    'symptomes', 'diagnostic', 'traitement', 'tension',
    'poids_kg', 'taille_cm', 'temperature', 'notes',
  ];
  const sets = [];
  const values = [];
  for (const field of allowedFields) {
    if (data[field] !== undefined) {
      sets.push(`${field} = ?`);
      values.push(data[field]);
    }
  }

  await pool.query(`UPDATE consultations SET ${sets.join(', ')} WHERE id = ?`, [...values, id]);
  return getConsultationDetail(id, viewer);
}

// GET list: medecin -> own only, patient -> own only, admin -> all.
export async function listConsultations(filters, viewer) {
  const { page = 1, limit = 20, patient_id, medecin_id, specialite_id, avec_ordonnance, statut_paiement, ordre, date_debut, date_fin } = filters;
  const isAdmin = viewer.role === 'admin';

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
  } else {
    if (patient_id !== undefined) {
      conditions.push('c.patient_id = ?');
      values.push(patient_id);
    }
    if (medecin_id !== undefined) {
      conditions.push('c.medecin_id = ?');
      values.push(medecin_id);
    }
  }

  // For medecin/patient, explicit filters intersect with the forced scope.
  if (viewer.role === 'medecin' && patient_id !== undefined) {
    conditions.push('c.patient_id = ?');
    values.push(patient_id);
  }
  if (viewer.role === 'patient' && medecin_id !== undefined) {
    conditions.push('c.medecin_id = ?');
    values.push(medecin_id);
  }

  if (date_debut) {
    conditions.push('c.date_consultation >= ?');
    values.push(parseAppointmentDateTime(date_debut)?.wall);
  }
  if (date_fin) {
    conditions.push('c.date_consultation <= ?');
    values.push(parseAppointmentDateTime(date_fin)?.wall);
  }
  if (specialite_id !== undefined) {
    conditions.push('m.specialite_id = ?');
    values.push(specialite_id);
  }
  if (avec_ordonnance === 'oui') {
    conditions.push('EXISTS (SELECT 1 FROM ordonnances o WHERE o.consultation_id = c.id)');
  } else if (avec_ordonnance === 'non') {
    conditions.push('NOT EXISTS (SELECT 1 FROM ordonnances o WHERE o.consultation_id = c.id)');
  }
  // Payment status filter: admin only (payment fields never leak to
  // medecin/patient responses — the filter is simply not applied for them).
  if (isAdmin && statut_paiement) {
    conditions.push(
      `(CASE WHEN (${SOLDE_PAID_SQL}) >= m.tarif_consultation THEN 'paye' WHEN (${SOLDE_PAID_SQL}) > 0 THEN 'partiel' ELSE 'impaye' END) = ?`
    );
    values.push(statut_paiement);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const countFrom = 'FROM consultations c INNER JOIN medecins m ON m.id = c.medecin_id';

  const [countRows] = await pool.query(`SELECT COUNT(*) AS total ${countFrom} ${where}`, values);
  const total = countRows[0].total;

  const dir = ordre === 'asc' ? 'ASC' : 'DESC';
  const offset = (page - 1) * limit;
  const [rows] = await pool.query(
    `${isAdmin ? ADMIN_CONSULTATION_SELECT : CONSULTATION_SELECT} ${where} ORDER BY c.date_consultation ${dir}, c.id ${dir} LIMIT ? OFFSET ?`,
    [...values, limit, offset]
  );

  return {
    consultations: rows.map((row) => mapConsultation(row, undefined, { includePayment: isAdmin })),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}
