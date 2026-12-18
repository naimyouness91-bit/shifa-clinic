import { pool } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { addDaysToDateOnly, nowLocalString, parseAppointmentDateTime, todayLocalString, previousMonthSamePeriodBounds } from '../utils/datetime.js';

// Money is always returned as a NUMBER rounded to 2 decimals (never a string).
export function toMoney(value) {
  if (value === null || value === undefined) return 0;
  return Math.round(Number(value) * 100) / 100;
}

function formatMoney(value) {
  return toMoney(value).toFixed(2);
}

const PAIEMENT_SELECT = `
  SELECT
    pa.id,
    pa.consultation_id,
    c.patient_id,
    COALESCE(pu.nom, p.nom) AS patient_nom,
    COALESCE(pu.prenom, p.prenom) AS patient_prenom,
    c.medecin_id,
    CONCAT(mu.prenom, ' ', mu.nom) AS medecin_nom,
    mu.nom AS medecin_lastname,
    mu.prenom AS medecin_firstname,
    s.nom AS specialite,
    DATE_FORMAT(c.date_consultation, '%Y-%m-%dT%T') AS consultation_date,
    pa.montant,
    pa.mode_paiement,
    pa.statut,
    DATE_FORMAT(pa.date_paiement, '%Y-%m-%dT%T') AS date_paiement,
    pa.reference,
    pa.encaisse_par,
    CASE WHEN eu.id IS NULL THEN NULL ELSE CONCAT(eu.prenom, ' ', eu.nom) END AS encaisse_par_nom,
    pa.created_at,
    pa.updated_at
  FROM paiements pa
  INNER JOIN consultations c ON c.id = pa.consultation_id
  INNER JOIN patients p ON p.id = c.patient_id
  LEFT JOIN users pu ON pu.id = p.user_id
  INNER JOIN medecins m ON m.id = c.medecin_id
  INNER JOIN users mu ON mu.id = m.user_id
  LEFT JOIN specialites s ON s.id = m.specialite_id
  LEFT JOIN users eu ON eu.id = pa.encaisse_par
`;

function mapPaiement(row) {
  return {
    id: row.id,
    consultation_id: row.consultation_id,
    patient_id: row.patient_id,
    patient_nom: `${row.patient_prenom} ${row.patient_nom}`,
    patient: { id: row.patient_id, nom: row.patient_nom, prenom: row.patient_prenom },
    medecin_id: row.medecin_id,
    medecin_nom: row.medecin_nom,
    medecin: { id: row.medecin_id, nom: row.medecin_lastname, prenom: row.medecin_firstname },
    specialite: row.specialite,
    consultation_date: row.consultation_date,
    montant: toMoney(row.montant),
    mode_paiement: row.mode_paiement,
    statut: row.statut,
    date_paiement: row.date_paiement,
    reference: row.reference,
    encaisse_par: row.encaisse_par,
    encaisse_par_nom: row.encaisse_par_nom,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// viewer: { role, userId, patientId, medecinId }
function assertCanViewPaiement(row, viewer) {
  if (viewer.role === 'medecin' && row.medecin_id !== viewer.medecinId) {
    throw new ApiError(403, 'Accès refusé : ce paiement ne concerne pas ce médecin.');
  }
  if (viewer.role === 'patient' && row.patient_id !== viewer.patientId) {
    throw new ApiError(403, 'Accès refusé : ce paiement ne vous concerne pas.');
  }
}

async function fetchPaiementOr404(id, executor = pool) {
  const [rows] = await executor.query(`${PAIEMENT_SELECT} WHERE pa.id = ? LIMIT 1`, [id]);
  if (rows.length === 0) {
    throw new ApiError(404, 'Paiement introuvable.');
  }
  return rows[0];
}

// Shared solde SQL fragment (correlated on consultations alias `c`):
// total actually received (paye/partiel) for consultation c. Used by the
// admin consultation list so the formula lives in exactly one place.
export const SOLDE_PAID_SQL = `(SELECT COALESCE(SUM(p.montant), 0) FROM paiements p WHERE p.consultation_id = c.id AND p.statut IN ('paye', 'partiel'))`;

// Shared solde status rule (see getConsultationSolde).
export function statutPaiementFor(tarif, totalPaye) {
  const t = toMoney(tarif);
  const p = toMoney(totalPaye);
  return p >= t ? 'paye' : p > 0 ? 'partiel' : 'impaye';
}

// Sum of amounts actually received (paye/partiel only) for a consultation.
async function sumPaidForConsultation(consultationId, executor = pool, excludePaiementId = null) {
  const [rows] = excludePaiementId
    ? await executor.query(
        "SELECT COALESCE(SUM(montant), 0) AS total FROM paiements WHERE consultation_id = ? AND statut IN ('paye', 'partiel') AND id <> ?",
        [consultationId, excludePaiementId]
      )
    : await executor.query(
        "SELECT COALESCE(SUM(montant), 0) AS total FROM paiements WHERE consultation_id = ? AND statut IN ('paye', 'partiel')",
        [consultationId]
      );
  return toMoney(rows[0].total);
}

// Shared business rule for create + statut correction:
//  - statut 'paye' requires the CUMULATIVE paid total to reach the tarif
//    (a completing payment can therefore be marked 'paye');
//  - cumulative paid must never exceed the tarif.
function assertMontantCoherence({ tarif, paidBefore, montant, statut }) {
  const totalAfter = toMoney(paidBefore + montant);
  if (statut === 'paye' && totalAfter < tarif) {
    throw new ApiError(
      400,
      `Le montant total (${formatMoney(totalAfter)} DH) est inférieur au tarif (${formatMoney(tarif)} DH) : utilisez le statut 'partiel'.`
    );
  }
  if ((statut === 'paye' || statut === 'partiel') && totalAfter > tarif) {
    throw new ApiError(
      409,
      `Le total payé (${formatMoney(totalAfter)} DH) dépasserait le tarif (${formatMoney(tarif)} DH). Montant restant : ${formatMoney(tarif - paidBefore)} DH.`
    );
  }
  return totalAfter;
}

// POST /api/paiements (secretaire/admin - route level).
export async function createPaiement(data, viewer) {
  const connection = await pool.getConnection();
  let paiementId;
  try {
    await connection.beginTransaction();

    // Lock the consultation row: serializes payments for the same
    // consultation so the total can never exceed the tarif by race.
    const [consultationRows] = await connection.query(
      'SELECT c.id, c.patient_id, c.medecin_id, m.tarif_consultation FROM consultations c INNER JOIN medecins m ON m.id = c.medecin_id WHERE c.id = ? FOR UPDATE',
      [data.consultation_id]
    );
    if (consultationRows.length === 0) {
      throw new ApiError(404, 'Consultation introuvable.');
    }
    const tarif = toMoney(consultationRows[0].tarif_consultation);

    const paidBefore = await sumPaidForConsultation(data.consultation_id, connection);
    assertMontantCoherence({ tarif, paidBefore, montant: data.montant, statut: data.statut });

    const datePaiement = data.statut === 'impaye' ? null : nowLocalString();
    const [result] = await connection.query(
      'INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, reference, encaisse_par) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        data.consultation_id,
        data.montant,
        data.mode_paiement,
        data.statut,
        datePaiement,
        data.reference ?? null,
        viewer.userId, // encaisse_par always from the token
      ]
    );
    paiementId = result.insertId;

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return getPaiementDetail(paiementId, viewer);
}

export async function getPaiementDetail(id, viewer) {
  const row = await fetchPaiementOr404(id);
  assertCanViewPaiement(row, viewer);
  return mapPaiement(row);
}

// Shared list implementation (secretaire/admin route + patient self route).
export async function listPaiements(filters, viewer) {
  const { page = 1, limit = 20, consultation_id, patient_id, medecin_id, statut, mode_paiement, date_debut, date_fin } = filters;

  const conditions = [];
  const values = [];

  if (viewer.role === 'patient') {
    if (!viewer.patientId) {
      throw new ApiError(404, 'Aucun dossier patient lié à ce compte.');
    }
    conditions.push('c.patient_id = ?');
    values.push(viewer.patientId);
  } else if (viewer.role === 'medecin') {
    conditions.push('c.medecin_id = ?');
    values.push(viewer.medecinId);
  }

  if (consultation_id !== undefined) {
    conditions.push('pa.consultation_id = ?');
    values.push(consultation_id);
  }
  if (patient_id !== undefined && viewer.role !== 'patient') {
    conditions.push('c.patient_id = ?');
    values.push(patient_id);
  }
  if (medecin_id !== undefined) {
    conditions.push('c.medecin_id = ?');
    values.push(medecin_id);
  }
  if (statut !== undefined) {
    conditions.push('pa.statut = ?');
    values.push(statut);
  }
  if (mode_paiement !== undefined) {
    conditions.push('pa.mode_paiement = ?');
    values.push(mode_paiement);
  }
  if (date_debut) {
    conditions.push('pa.date_paiement >= ?');
    values.push(parseAppointmentDateTime(date_debut)?.wall);
  }
  if (date_fin) {
    conditions.push('pa.date_paiement <= ?');
    values.push(parseAppointmentDateTime(date_fin)?.wall);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM paiements pa INNER JOIN consultations c ON c.id = pa.consultation_id ${where}`,
    values
  );
  const total = countRows[0].total;

  const offset = (page - 1) * limit;
  const [rows] = await pool.query(
    `${PAIEMENT_SELECT} ${where} ORDER BY pa.date_paiement DESC, pa.id DESC LIMIT ? OFFSET ?`,
    [...values, limit, offset]
  );

  return {
    paiements: rows.map(mapPaiement),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

function monthWallBounds(year, monthIndex) {
  const start = `${year}-${pad2(monthIndex + 1)}-01 00:00:00`;
  const next = new Date(Date.UTC(year, monthIndex + 1, 1, 12));
  return { start, endExclusive: `${next.getUTCFullYear()}-${pad2(next.getUTCMonth() + 1)}-01 00:00:00` };
}

function mapAEncaisserRow(row) {
  const tarif = toMoney(row.tarif);
  const totalPaye = toMoney(row.total_paye);
  return {
    consultation_id: row.consultation_id,
    date_consultation: row.date_consultation,
    patient: {
      id: row.patient_id,
      nom: row.patient_nom,
      prenom: row.patient_prenom,
      cin: row.cin,
      telephone: row.patient_telephone,
    },
    medecin: {
      id: row.medecin_id,
      nom: row.medecin_nom,
      prenom: row.medecin_prenom,
      specialite: row.specialite,
    },
    tarif,
    total_paye: totalPaye,
    reste_a_payer: toMoney(tarif - totalPaye),
    statut_calcule: totalPaye > 0 ? 'partiel' : 'impaye',
  };
}

// GET /api/paiements/a-encaisser (secretaire/admin): consultations with a
// remaining balance. ONLY non-medical fields are selected/returned.
export async function listAEncaisser(filters) {
  const {
    page = 1,
    limit = 20,
    search,
    patient_id,
    medecin_id,
    date_debut,
    date_fin,
    anciennete_min_jours,
    statut,
    sort = 'anciennete',
  } = filters;

  const conditions = [];
  const values = [];

  if (search) {
    conditions.push(
      "(p.nom LIKE ? OR p.prenom LIKE ? OR CONCAT(p.prenom, ' ', p.nom) LIKE ? OR CONCAT(p.nom, ' ', p.prenom) LIKE ? OR p.cin LIKE ? OR p.telephone LIKE ?)"
    );
    const term = `%${search}%`;
    values.push(term, term, term, term, term, term);
  }
  if (patient_id !== undefined) {
    conditions.push('c.patient_id = ?');
    values.push(patient_id);
  }
  if (medecin_id !== undefined) {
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

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const baseQuery = `
    SELECT
      c.id AS consultation_id,
      DATE_FORMAT(c.date_consultation, '%Y-%m-%dT%T') AS date_consultation,
      c.patient_id,
      COALESCE(pu.nom, p.nom) AS patient_nom,
      COALESCE(pu.prenom, p.prenom) AS patient_prenom,
      p.cin,
      COALESCE(pu.telephone, p.telephone) AS patient_telephone,
      c.medecin_id,
      mu.nom AS medecin_nom,
      mu.prenom AS medecin_prenom,
      s.nom AS specialite,
      m.tarif_consultation AS tarif,
      ${SOLDE_PAID_SQL} AS total_paye
    FROM consultations c
    INNER JOIN patients p ON p.id = c.patient_id
    LEFT JOIN users pu ON pu.id = p.user_id
    INNER JOIN medecins m ON m.id = c.medecin_id
    INNER JOIN users mu ON mu.id = m.user_id
    LEFT JOIN specialites s ON s.id = m.specialite_id
    ${where}
  `;

  const balanceWhere = [];
  const balanceValues = [...values];
  balanceWhere.push('(sub.tarif - sub.total_paye) > 0');
  if (anciennete_min_jours === 30 || anciennete_min_jours === 90) {
    // Compare by calendar day (local DB dates) to keep the "jours" filter intuitive.
    balanceWhere.push(`DATE(sub.date_consultation) <= ?`);
    balanceValues.push(addDaysToDateOnly(todayLocalString(), -anciennete_min_jours));
  }
  if (statut === 'impaye') {
    balanceWhere.push('sub.total_paye <= 0');
  } else if (statut === 'partiel') {
    balanceWhere.push('sub.total_paye > 0 AND (sub.tarif - sub.total_paye) > 0');
  }
  const balanceSql = `WHERE ${balanceWhere.join(' AND ')}`;

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total, COALESCE(SUM(sub.tarif - sub.total_paye), 0) AS reste_total
     FROM (${baseQuery}) sub ${balanceSql}`,
    balanceValues
  );
  const total = Number(countRows[0].total || 0);
  const totaux = { nb: total, reste_total: toMoney(countRows[0].reste_total) };

  const orderBy =
    sort === 'reste'
      ? 'ORDER BY (sub.tarif - sub.total_paye) DESC, sub.date_consultation ASC, sub.consultation_id ASC'
      : sort === 'patient'
        ? 'ORDER BY sub.patient_nom ASC, sub.patient_prenom ASC, sub.date_consultation ASC, sub.consultation_id ASC'
        : 'ORDER BY sub.date_consultation ASC, sub.consultation_id ASC'; // anciennete = oldest first

  const offset = (page - 1) * limit;
  const [rows] = await pool.query(
    `SELECT * FROM (${baseQuery}) sub ${balanceSql} ${orderBy} LIMIT ? OFFSET ?`,
    [...balanceValues, limit, offset]
  );

  return {
    a_encaisser: rows.map(mapAEncaisserRow),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
    totaux,
  };
}

// GET /api/paiements/resume (secretaire/admin): KPI source of truth.
// One aggregate query set, parameterized (no user input in SQL).
export async function getPaiementsResume() {
  const today = todayLocalString();
  const tomorrow = addDaysToDateOnly(today, 1);
  const now = new Date();
  const month = monthWallBounds(now.getFullYear(), now.getMonth());
  const prevSame = previousMonthSamePeriodBounds();
  const d30 = addDaysToDateOnly(today, -30);
  const d90 = addDaysToDateOnly(today, -90);

  const [kpiRows, todayRows, monthRows, prevRows] = await Promise.all([
    pool.query(
      `SELECT
         COALESCE(SUM(reste), 0) AS total_a_encaisser,
         COUNT(*) AS nb_dossiers_a_solder,
         COALESCE(SUM(CASE WHEN total_paye <= 0 THEN 1 ELSE 0 END), 0) AS nb_impayes,
         COALESCE(SUM(CASE WHEN total_paye > 0 THEN 1 ELSE 0 END), 0) AS nb_partiels,
         COALESCE(SUM(CASE WHEN consultation_day <= ? THEN 1 ELSE 0 END), 0) AS sup_30j_count,
         COALESCE(SUM(CASE WHEN consultation_day <= ? THEN reste ELSE 0 END), 0) AS sup_30j_amount,
         COALESCE(SUM(CASE WHEN consultation_day <= ? THEN 1 ELSE 0 END), 0) AS sup_90j_count,
         COALESCE(SUM(CASE WHEN consultation_day <= ? THEN reste ELSE 0 END), 0) AS sup_90j_amount
       FROM (
         SELECT
           (m.tarif_consultation - (${SOLDE_PAID_SQL})) AS reste,
           (${SOLDE_PAID_SQL}) AS total_paye,
           DATE(c.date_consultation) AS consultation_day
         FROM consultations c
         INNER JOIN medecins m ON m.id = c.medecin_id
       ) sub
       WHERE sub.reste > 0`,
      [d30, d30, d90, d90]
    ),
    pool.query(
      `SELECT COALESCE(SUM(montant), 0) AS total, COUNT(*) AS nb
       FROM paiements
       WHERE statut IN ('paye', 'partiel') AND date_paiement >= ? AND date_paiement < ?`,
      [`${today} 00:00:00`, `${tomorrow} 00:00:00`]
    ),
    pool.query(
      `SELECT COALESCE(SUM(montant), 0) AS total, COUNT(*) AS nb
       FROM paiements
       WHERE statut IN ('paye', 'partiel') AND date_paiement >= ? AND date_paiement < ?`,
      [month.start, month.endExclusive]
    ),
    pool.query(
      `SELECT COALESCE(SUM(montant), 0) AS total, COUNT(*) AS nb
       FROM paiements
       WHERE statut IN ('paye', 'partiel') AND date_paiement >= ? AND date_paiement < ?`,
      [prevSame.start, prevSame.endExclusive]
    ),
  ]);

  const k = kpiRows[0][0] || {};
  const t = todayRows[0][0] || {};
  const m = monthRows[0][0] || {};
  const p = prevRows[0][0] || {};
  return {
    total_a_encaisser: toMoney(k.total_a_encaisser),
    nb_dossiers_a_solder: Number(k.nb_dossiers_a_solder || 0),
    nb_impayes: Number(k.nb_impayes || 0),
    nb_partiels: Number(k.nb_partiels || 0),
    encaisse_aujourdhui: toMoney(t.total),
    nb_paiements_aujourdhui: Number(t.nb || 0),
    encaisse_ce_mois: toMoney(m.total),
    nb_paiements_ce_mois: Number(m.nb || 0),
    encaisse_mois_precedent_meme_periode: toMoney(p.total),
    nb_paiements_mois_precedent_meme_periode: Number(p.nb || 0),
    anciennete: {
      sup_30j: { count: Number(k.sup_30j_count || 0), amount: toMoney(k.sup_30j_amount) },
      sup_90j: { count: Number(k.sup_90j_count || 0), amount: toMoney(k.sup_90j_amount) },
    },
  };
}

// PATCH /:id/statut (admin only - route level). Same coherence rules.
export async function patchPaiementStatut(id, statut, viewer) {
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const [rows] = await connection.query(
      'SELECT id, consultation_id, montant, statut FROM paiements WHERE id = ? FOR UPDATE',
      [id]
    );
    if (rows.length === 0) {
      throw new ApiError(404, 'Paiement introuvable.');
    }
    const paiement = rows[0];

    const [consultationRows] = await connection.query(
      'SELECT m.tarif_consultation FROM consultations c INNER JOIN medecins m ON m.id = c.medecin_id WHERE c.id = ? FOR UPDATE',
      [paiement.consultation_id]
    );
    const tarif = toMoney(consultationRows[0].tarif_consultation);

    if (statut === 'paye' || statut === 'partiel') {
      const paidBefore = await sumPaidForConsultation(paiement.consultation_id, connection, id);
      assertMontantCoherence({
        tarif,
        paidBefore,
        montant: toMoney(paiement.montant),
        statut,
      });
    }

    if (statut === 'impaye') {
      await connection.query('UPDATE paiements SET statut = ? WHERE id = ?', [statut, id]);
    } else {
      await connection.query(
        'UPDATE paiements SET statut = ?, date_paiement = COALESCE(date_paiement, NOW()) WHERE id = ?',
        [statut, id]
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return getPaiementDetail(id, viewer);
}

// GET /api/consultations/:id/solde
export async function getConsultationSolde(consultationId, viewer) {
  const [rows] = await pool.query(
    `SELECT c.id, c.patient_id, c.medecin_id, m.tarif_consultation
     FROM consultations c
     INNER JOIN medecins m ON m.id = c.medecin_id
     WHERE c.id = ? LIMIT 1`,
    [consultationId]
  );
  if (rows.length === 0) {
    throw new ApiError(404, 'Consultation introuvable.');
  }
  const consultation = rows[0];

  if (viewer.role === 'medecin' && consultation.medecin_id !== viewer.medecinId) {
    throw new ApiError(403, 'Accès refusé : cette consultation ne concerne pas ce médecin.');
  }
  if (viewer.role === 'patient' && consultation.patient_id !== viewer.patientId) {
    throw new ApiError(403, 'Accès refusé : cette consultation ne vous concerne pas.');
  }

  const tarif = toMoney(consultation.tarif_consultation);
  const totalPaye = await sumPaidForConsultation(consultationId);
  const reste = toMoney(tarif - totalPaye);

  const statut = statutPaiementFor(tarif, totalPaye);

  return {
    consultation_id: consultation.id,
    patient_id: consultation.patient_id,
    medecin_id: consultation.medecin_id,
    tarif,
    total_paye: totalPaye,
    montant_paye: totalPaye,
    reste_a_payer: reste,
    statut,
    statut_calcule: statut,
  };
}
