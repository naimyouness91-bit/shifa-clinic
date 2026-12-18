import { pool } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import {
  todayLocalString,
  nowLocalString,
  weekdayFrFromDateOnly,
  addDaysToDateOnly,
  timeToMinutes,
  minutesToTime,
  parseAppointmentDateTime,
} from '../utils/datetime.js';

// ---------------------------------------------------------------------------
// Row mapping / SQL
// ---------------------------------------------------------------------------

// patients.user_id can be NULL (patient without account): LEFT JOIN users
// and fall back to the patients row names via COALESCE.
const RDV_SELECT = `
  SELECT
    r.id,
    r.patient_id,
    COALESCE(CONCAT(pu.prenom, ' ', pu.nom), CONCAT(p.prenom, ' ', p.nom)) AS patient_nom,
    COALESCE(pu.nom, p.nom) AS patient_lastname,
    COALESCE(pu.prenom, p.prenom) AS patient_firstname,
    COALESCE(pu.telephone, p.telephone) AS patient_telephone,
    DATE_FORMAT(p.date_naissance, '%Y-%m-%d') AS patient_date_naissance,
    r.medecin_id,
    CONCAT(mu.prenom, ' ', mu.nom) AS medecin_nom,
    mu.nom AS medecin_lastname,
    mu.prenom AS medecin_firstname,
    m.tarif_consultation AS tarif_consultation,
    s.nom AS specialite,
    DATE_FORMAT(r.date_debut, '%Y-%m-%dT%T') AS date_debut,
    DATE_FORMAT(r.date_fin, '%Y-%m-%dT%T') AS date_fin,
    r.statut,
    r.motif,
    c.id AS consultation_id,
    r.created_by,
    CONCAT(cb.prenom, ' ', cb.nom) AS created_by_nom,
    r.created_at,
    r.updated_at
  FROM rendez_vous r
  INNER JOIN patients p ON p.id = r.patient_id
  LEFT JOIN users pu ON pu.id = p.user_id
  INNER JOIN medecins m ON m.id = r.medecin_id
  INNER JOIN users mu ON mu.id = m.user_id
  LEFT JOIN specialites s ON s.id = m.specialite_id
  LEFT JOIN consultations c ON c.rendez_vous_id = r.id
  LEFT JOIN users cb ON cb.id = r.created_by
`;

function mapRendezVous(row) {
  return {
    id: row.id,
    patient_id: row.patient_id,
    patient_nom: row.patient_nom,
    patient: {
      id: row.patient_id,
      nom: row.patient_lastname,
      prenom: row.patient_firstname,
      telephone: row.patient_telephone ?? null,
      date_naissance: row.patient_date_naissance ?? null,
    },
    medecin_id: row.medecin_id,
    medecin_nom: row.medecin_nom,
    medecin: {
      id: row.medecin_id,
      nom: row.medecin_lastname,
      prenom: row.medecin_firstname,
    },
    tarif_consultation: row.tarif_consultation === null || row.tarif_consultation === undefined ? null : Number(row.tarif_consultation),
    specialite: row.specialite,
    date_debut: row.date_debut,
    date_fin: row.date_fin,
    statut: row.statut,
    motif: row.motif,
    consultation_id: row.consultation_id ?? null,
    created_by: row.created_by,
    created_by_nom: row.created_by_nom ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

// viewer: { role, userId, patientId, medecinId }
function assertCanAccessRendezVous(row, viewer) {
  if (viewer.role === 'medecin' && row.medecin_id !== viewer.medecinId) {
    throw new ApiError(403, 'Accès refusé : ce rendez-vous ne concerne pas ce médecin.');
  }
  if (viewer.role === 'patient' && row.patient_id !== viewer.patientId) {
    throw new ApiError(403, 'Accès refusé : ce rendez-vous ne vous concerne pas.');
  }
}

// ---------------------------------------------------------------------------
// Slot computation
// ---------------------------------------------------------------------------

function generateRawSlots(dateOnly, horaireRows) {
  const slots = [];
  for (const row of horaireRows) {
    const start = timeToMinutes(row.heure_debut);
    const end = timeToMinutes(row.heure_fin);
    const duration = Number(row.duree_creneau_minutes);
    for (let t = start; t + duration <= end; t += duration) {
      const debut = minutesToTime(t);
      const fin = minutesToTime(t + duration);
      slots.push({
        debut,
        fin,
        date_debut: `${dateOnly}T${debut}:00`,
        date_fin: `${dateOnly}T${fin}:00`,
        wall_debut: `${dateOnly} ${debut}:00`,
        wall_fin: `${dateOnly} ${fin}:00`,
      });
    }
  }
  return slots.sort((a, b) => a.wall_debut.localeCompare(b.wall_debut));
}

async function getHorairesForWeekday(medecinId, jourSemaine, executor = pool) {
  const [rows] = await executor.query(
    'SELECT heure_debut, heure_fin, duree_creneau_minutes FROM horaires_medecin WHERE medecin_id = ? AND jour_semaine = ? ORDER BY heure_debut ASC',
    [medecinId, jourSemaine]
  );
  return rows;
}

async function getExistingRendezVous(medecinId, dayStartWall, dayEndWall, executor = pool) {
  const [rows] = await executor.query(
    `SELECT DATE_FORMAT(date_debut, '%Y-%m-%d %H:%i:%s') AS date_debut,
            DATE_FORMAT(date_fin, '%Y-%m-%d %H:%i:%s') AS date_fin
     FROM rendez_vous
     WHERE medecin_id = ? AND statut <> 'annule' AND date_debut < ? AND date_fin > ?`,
    [medecinId, dayEndWall, dayStartWall]
  );
  return rows;
}

function slotOverlaps(slot, rdv) {
  return slot.wall_debut < rdv.date_fin && slot.wall_fin > rdv.date_debut;
}

// Single source of truth for free-slot computation: used by both
// GET /medecins/:id/creneaux and the admin list's "prochain créneau libre"
// enrichment (which preloads shifts/appointments in bulk).
export function computeFreeSlotsForDate(
  dateOnly,
  horaireRows,
  existingRows,
  { today = todayLocalString(), nowWall = nowLocalString() } = {}
) {
  const rawSlots = generateRawSlots(dateOnly, horaireRows);
  const isToday = dateOnly === today;
  return rawSlots
    .filter((slot) => !isToday || slot.wall_debut > nowWall)
    .filter((slot) => !existingRows.some((rdv) => slotOverlaps(slot, rdv)))
    .map((slot) => ({
      debut: slot.debut,
      fin: slot.fin,
      date_debut: slot.date_debut,
      date_fin: slot.date_fin,
    }));
}

// Next free slot (ISO local datetime) for each doctor over the next N days
// (today included). Reuses computeFreeSlotsForDate / generateRawSlots so the
// result is guaranteed identical to GET /medecins/:id/creneaux.
export async function getProchainCreneauLibreByMedecin(medecinIds, maxJours = 14) {
  const result = new Map();
  const ids = [...new Set(medecinIds.map(Number).filter((id) => Number.isInteger(id) && id > 0))];
  for (const id of ids) result.set(id, null);
  if (ids.length === 0) return result;

  const placeholders = ids.map(() => '?').join(', ');
  const today = todayLocalString();
  const nowWall = nowLocalString();
  const endExclusive = `${addDaysToDateOnly(today, maxJours)} 00:00:00`;
  const dates = Array.from({ length: maxJours }, (_, i) => addDaysToDateOnly(today, i));

  const [horaireRows] = await pool.query(
    `SELECT medecin_id, jour_semaine,
            DATE_FORMAT(heure_debut, '%H:%i') AS heure_debut,
            DATE_FORMAT(heure_fin, '%H:%i') AS heure_fin,
            duree_creneau_minutes
     FROM horaires_medecin
     WHERE medecin_id IN (${placeholders})
     ORDER BY medecin_id ASC, heure_debut ASC`,
    ids
  );
  const [rdvRows] = await pool.query(
    `SELECT medecin_id,
            DATE_FORMAT(date_debut, '%Y-%m-%d %H:%i:%s') AS date_debut,
            DATE_FORMAT(date_fin, '%Y-%m-%d %H:%i:%s') AS date_fin
     FROM rendez_vous
     WHERE medecin_id IN (${placeholders})
       AND statut <> 'annule'
       AND date_debut < ?
       AND date_fin > ?`,
    [...ids, endExclusive, `${today} 00:00:00`]
  );

  const horairesByMedecin = new Map();
  for (const h of horaireRows) {
    const list = horairesByMedecin.get(h.medecin_id) ?? [];
    list.push(h);
    horairesByMedecin.set(h.medecin_id, list);
  }
  const rdvByMedecin = new Map();
  for (const r of rdvRows) {
    const list = rdvByMedecin.get(r.medecin_id) ?? [];
    list.push(r);
    rdvByMedecin.set(r.medecin_id, list);
  }

  for (const id of ids) {
    const horaires = horairesByMedecin.get(id) ?? [];
    if (horaires.length === 0) continue;
    const existing = rdvByMedecin.get(id) ?? [];
    for (const dateOnly of dates) {
      const jour = weekdayFrFromDateOnly(dateOnly);
      const dayHoraires = horaires.filter((h) => h.jour_semaine === jour);
      if (dayHoraires.length === 0) continue;
      const slots = computeFreeSlotsForDate(dateOnly, dayHoraires, existing, { today, nowWall });
      if (slots.length > 0) {
        result.set(id, slots[0].date_debut);
        break;
      }
    }
  }
  return result;
}

// GET /api/medecins/:id/creneaux
export async function getFreeSlots(medecinId, dateOnly, viewerRole) {
  const [rows] = await pool.query(
    `SELECT m.id, m.user_id, m.tarif_consultation, u.nom, u.prenom, u.actif
     FROM medecins m
     INNER JOIN users u ON u.id = m.user_id
     WHERE m.id = ? LIMIT 1`,
    [medecinId]
  );
  if (rows.length === 0) {
    throw new ApiError(404, 'Médecin introuvable.');
  }
  const medecinRow = rows[0];
  if (!medecinRow.actif && viewerRole !== 'admin') {
    throw new ApiError(404, 'Médecin introuvable.');
  }

  const today = todayLocalString();
  if (dateOnly < today) {
    throw new ApiError(400, 'Impossible de consulter les créneaux pour une date passée.');
  }

  const jour = weekdayFrFromDateOnly(dateOnly);
  const horaires = await getHorairesForWeekday(medecinId, jour);

  const existing = await getExistingRendezVous(
    medecinId,
    `${dateOnly} 00:00:00`,
    `${addDaysToDateOnly(dateOnly, 1)} 00:00:00`
  );

  const nowWall = nowLocalString();
  const creneaux = computeFreeSlotsForDate(dateOnly, horaires, existing, { today, nowWall });

  return {
    medecin_id: medecinRow.id,
    medecin: { id: medecinRow.id, nom: medecinRow.nom, prenom: medecinRow.prenom },
    medecin_nom: `${medecinRow.prenom} ${medecinRow.nom}`,
    tarif_consultation: Number(medecinRow.tarif_consultation),
    date: dateOnly,
    jour_semaine: jour,
    creneaux,
    slots: creneaux,
  };
}

// Validates that parsedWall matches a generated slot for its day and
// returns { wall_debut, wall_fin }. Runs inside the caller's transaction.
async function resolveSlot(medecinId, parsed, executor) {
  const today = todayLocalString();
  if (parsed.date < today) {
    throw new ApiError(400, 'Impossible de réserver un créneau dans le passé.');
  }

  const jour = weekdayFrFromDateOnly(parsed.date);
  const horaires = await getHorairesForWeekday(medecinId, jour, executor);
  const rawSlots = generateRawSlots(parsed.date, horaires);
  const slot = rawSlots.find((s) => s.debut === parsed.time && parsed.seconds === 0);

  if (!slot) {
    throw new ApiError(
      400,
      "Ce créneau n'existe pas dans les horaires du médecin. Choisissez un créneau disponible."
    );
  }

  if (parsed.date === today && slot.wall_debut <= nowLocalString()) {
    throw new ApiError(400, 'Impossible de réserver un créneau dans le passé.');
  }

  return slot;
}

// ---------------------------------------------------------------------------
// Create (transactional, race-condition safe)
// ---------------------------------------------------------------------------

export async function createRendezVous(data, viewer) {
  let patientId;
  if (viewer.role === 'patient') {
    if (!viewer.patientId) {
      throw new ApiError(404, 'Aucun dossier patient lié à ce compte.');
    }
    patientId = viewer.patientId; // any patient_id in body is ignored
  } else {
    if (!data.patient_id) {
      throw new ApiError(400, "L'identifiant du patient (patient_id) est requis.");
    }
    patientId = data.patient_id;
  }

  const parsed = parseAppointmentDateTime(data.date_debut);
  if (!parsed) {
    throw new ApiError(400, "Format de date invalide (ex. 2026-12-16T09:00:00).");
  }

  const connection = await pool.getConnection();
  let rendezVousId;
  try {
    await connection.beginTransaction();

    // Serialize bookings per doctor: lock the medecin row first.
    // A concurrent transaction waits here, then its locking reads below
    // (FOR UPDATE) see the committed booking -> no double booking.
    const [medecinRows] = await connection.query(
      'SELECT m.id, u.actif FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE m.id = ? FOR UPDATE',
      [data.medecin_id]
    );
    if (medecinRows.length === 0) {
      throw new ApiError(404, 'Médecin introuvable.');
    }
    if (!medecinRows[0].actif) {
      throw new ApiError(400, 'Ce médecin est inactif et ne peut pas recevoir de rendez-vous.');
    }

    const [patientRows] = await connection.query(
      'SELECT id FROM patients WHERE id = ? LIMIT 1',
      [patientId]
    );
    if (patientRows.length === 0) {
      throw new ApiError(404, 'Patient introuvable.');
    }

    const slot = await resolveSlot(data.medecin_id, parsed, connection);

    // Doctor overlap (locking read).
    const [doctorConflicts] = await connection.query(
      `SELECT id FROM rendez_vous
       WHERE medecin_id = ? AND statut <> 'annule' AND date_debut < ? AND date_fin > ?
       FOR UPDATE`,
      [data.medecin_id, slot.wall_fin, slot.wall_debut]
    );
    if (doctorConflicts.length > 0) {
      throw new ApiError(409, "Ce créneau n'est plus disponible.");
    }

    // Patient overlap across all doctors (locking read).
    const [patientConflicts] = await connection.query(
      `SELECT id FROM rendez_vous
       WHERE patient_id = ? AND statut <> 'annule' AND date_debut < ? AND date_fin > ?
       FOR UPDATE`,
      [patientId, slot.wall_fin, slot.wall_debut]
    );
    if (patientConflicts.length > 0) {
      throw new ApiError(409, 'Le patient a déjà un rendez-vous qui chevauche ce créneau.');
    }

    const statut = viewer.role === 'patient' ? 'en_attente' : 'confirme';
    const [result] = await connection.query(
      'INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [patientId, data.medecin_id, slot.wall_debut, slot.wall_fin, data.motif ?? null, statut, viewer.userId]
    );
    rendezVousId = result.insertId;

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      throw new ApiError(400, 'Patient ou médecin introuvable.');
    }
    throw error;
  } finally {
    connection.release();
  }

  return getRendezVousDetail(rendezVousId, viewer);
}

// ---------------------------------------------------------------------------
// Read (list / detail / agenda) with role scoping
// ---------------------------------------------------------------------------

export async function listRendezVous(filters, viewer) {
  const { page = 1, limit = 20, date, date_debut, date_fin, medecin_id, patient_id, statut, ordre } = filters;
  // Sort direction is whitelisted by the zod schema (asc|desc); anything else
  // falls back to ASC so user input never reaches the ORDER BY clause raw.
  const orderDirection = ordre === 'desc' ? 'DESC' : 'ASC';

  const conditions = [];
  const values = [];

  // Role scoping (always enforced, whatever filters the client sends).
  if (viewer.role === 'medecin') {
    conditions.push('r.medecin_id = ?');
    values.push(viewer.medecinId);
  } else if (viewer.role === 'patient') {
    if (!viewer.patientId) {
      throw new ApiError(404, 'Aucun dossier patient lié à ce compte.');
    }
    conditions.push('r.patient_id = ?');
    values.push(viewer.patientId);
  } else if (medecin_id !== undefined) {
    conditions.push('r.medecin_id = ?');
    values.push(medecin_id);
  }

  if ((viewer.role === 'admin' || viewer.role === 'secretaire') && patient_id !== undefined) {
    conditions.push('r.patient_id = ?');
    values.push(patient_id);
  }
  if (statut !== undefined) {
    conditions.push('r.statut = ?');
    values.push(statut);
  }

  if (date) {
    // Single day, by appointment start.
    conditions.push("r.date_debut >= ? AND r.date_debut < ?");
    values.push(`${date} 00:00:00`, `${addDaysToDateOnly(date, 1)} 00:00:00`);
  }

  // Range filter: overlap semantics with the [date_debut, date_fin) window.
  const rangeStart = date_debut ? parseAppointmentDateTime(date_debut)?.wall : undefined;
  const rangeEnd = date_fin ? parseAppointmentDateTime(date_fin)?.wall : undefined;
  if (rangeStart) {
    conditions.push('r.date_fin > ?');
    values.push(rangeStart);
  }
  if (rangeEnd) {
    conditions.push('r.date_debut < ?');
    values.push(rangeEnd);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query(
    `SELECT COUNT(*) AS total FROM rendez_vous r ${where}`,
    values
  );
  const total = countRows[0].total;

  const offset = (page - 1) * limit;
  const [rows] = await pool.query(
    `${RDV_SELECT} ${where} ORDER BY r.date_debut ${orderDirection} LIMIT ? OFFSET ?`,
    [...values, limit, offset]
  );

  return {
    rendez_vous: rows.map(mapRendezVous),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

async function getRendezVousRowOr404(id, executor = pool) {
  const [rows] = await executor.query(`${RDV_SELECT} WHERE r.id = ? LIMIT 1`, [id]);
  if (rows.length === 0) {
    throw new ApiError(404, 'Rendez-vous introuvable.');
  }
  return rows[0];
}

export async function getRendezVousDetail(id, viewer) {
  const row = await getRendezVousRowOr404(id);
  assertCanAccessRendezVous(row, viewer);
  return mapRendezVous(row);
}

// GET /api/rendez-vous/agenda?date=YYYY-MM-DD (admin/secretaire).
// Every ACTIVE médecin with that weekday's shifts and the day's
// non-cancelled rendez-vous, plus per-doctor occupancy (booked slots /
// total slots generated from the shifts). No medical fields: only the
// minimal RDV subset below is mapped out of RDV_SELECT rows.
export async function getAgendaDay(dateStr) {
  const jourSemaine = weekdayFrFromDateOnly(dateStr);
  const nextDay = addDaysToDateOnly(dateStr, 1);

  const [medecinRows] = await pool.query(
    `SELECT m.id, u.nom, u.prenom, s.nom AS specialite, m.tarif_consultation
     FROM medecins m
     INNER JOIN users u ON u.id = m.user_id
     LEFT JOIN specialites s ON s.id = m.specialite_id
     WHERE u.actif = 1
     ORDER BY u.nom ASC, u.prenom ASC`
  );
  const [horaireRows] = await pool.query(
    `SELECT medecin_id, DATE_FORMAT(heure_debut, '%H:%i') AS heure_debut, DATE_FORMAT(heure_fin, '%H:%i') AS heure_fin, duree_creneau_minutes
     FROM horaires_medecin
     WHERE jour_semaine = ?
     ORDER BY medecin_id ASC, heure_debut ASC`,
    [jourSemaine]
  );
  const [rdvRows] = await pool.query(
    `${RDV_SELECT} WHERE r.date_debut >= ? AND r.date_debut < ? AND r.statut <> 'annule' ORDER BY r.date_debut ASC`,
    [`${dateStr} 00:00:00`, `${nextDay} 00:00:00`]
  );

  const horairesByMedecin = new Map();
  for (const h of horaireRows) {
    if (!horairesByMedecin.has(h.medecin_id)) horairesByMedecin.set(h.medecin_id, []);
    horairesByMedecin.get(h.medecin_id).push({
      heure_debut: h.heure_debut,
      heure_fin: h.heure_fin,
      duree_creneau_minutes: Number(h.duree_creneau_minutes),
    });
  }

  const wall = (iso) => String(iso).replace('T', ' ');
  const medecins = medecinRows.map((m) => {
    const horaires = horairesByMedecin.get(m.id) ?? [];
    const rdvs = rdvRows
      .filter((r) => r.medecin_id === m.id)
      .map((r) => ({
        id: r.id,
        patient: { id: r.patient_id, nom: r.patient_lastname, prenom: r.patient_firstname },
        date_debut: r.date_debut,
        date_fin: r.date_fin,
        motif: r.motif,
        statut: r.statut,
      }));

    // Occupancy: slots generated from the shifts, booked = distinct slots
    // overlapped by at least one rendez-vous of the day.
    let totalSlots = 0;
    let bookedSlots = 0;
    for (const shift of horaires) {
      const duree = shift.duree_creneau_minutes;
      if (!duree || duree <= 0) continue;
      const startMin = timeToMinutes(shift.heure_debut);
      const endMin = timeToMinutes(shift.heure_fin);
      for (let t = startMin; t + duree <= endMin; t += duree) {
        totalSlots += 1;
        const slotStart = `${dateStr} ${minutesToTime(t)}:00`;
        const slotEnd = `${dateStr} ${minutesToTime(t + duree)}:00`;
        const taken = rdvs.some((r) => slotStart < wall(r.date_fin) && slotEnd > wall(r.date_debut));
        if (taken) bookedSlots += 1;
      }
    }

    return {
      id: m.id,
      nom: m.nom,
      prenom: m.prenom,
      specialite: m.specialite,
      tarif_consultation: m.tarif_consultation === null || m.tarif_consultation === undefined ? null : Number(m.tarif_consultation),
      horaires,
      rendez_vous: rdvs,
      occupation: { reservees: bookedSlots, total: totalSlots },
    };
  });

  return { date: dateStr, jour_semaine: jourSemaine, medecins };
}

// GET /api/rendez-vous/aujourdhui - medecin: own agenda; secretaire/admin: all.
export async function getTodayAgenda(viewer) {
  const today = todayLocalString();
  const conditions = ["r.date_debut >= ?", "r.date_debut < ?"];
  const values = [`${today} 00:00:00`, `${addDaysToDateOnly(today, 1)} 00:00:00`];

  if (viewer.role === 'medecin') {
    conditions.push('r.medecin_id = ?');
    values.push(viewer.medecinId);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const [rows] = await pool.query(
    `${RDV_SELECT} ${where} ORDER BY r.date_debut ASC`,
    values
  );

  return {
    date: today,
    rendez_vous: rows.map(mapRendezVous),
  };
}

// GET /api/rendez-vous/compteurs - tab counters in ONE parameterized query.
// Global counts (manual list filters never apply); role scoping mirrors
// listRendezVous: medecin = own, patient = own, admin/secretaire = all.
//  - aujourdhui : date_debut today (any statut, like the "Aujourd'hui" tab)
//  - a_venir    : date_fin after now (overlap semantics of the list's
//                 date_debut filter, includes ongoing appointments)
//  - en_attente : statut = 'en_attente' (any date, like its tab)
export async function getCompteurs(viewer) {
  const today = todayLocalString();
  const conditions = [];
  const scopeValues = [];

  if (viewer.role === 'medecin') {
    if (!viewer.medecinId) return { aujourdhui: 0, a_venir: 0, en_attente: 0 };
    conditions.push('medecin_id = ?');
    scopeValues.push(viewer.medecinId);
  } else if (viewer.role === 'patient') {
    if (!viewer.patientId) {
      throw new ApiError(404, 'Aucun dossier patient lié à ce compte.');
    }
    conditions.push('patient_id = ?');
    scopeValues.push(viewer.patientId);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await pool.query(
    `SELECT
       COALESCE(SUM(CASE WHEN date_debut >= ? AND date_debut < ? THEN 1 ELSE 0 END), 0) AS aujourdhui,
       COALESCE(SUM(CASE WHEN date_fin > ? THEN 1 ELSE 0 END), 0) AS a_venir,
       COALESCE(SUM(CASE WHEN statut = 'en_attente' THEN 1 ELSE 0 END), 0) AS en_attente
     FROM rendez_vous ${where}`,
    [`${today} 00:00:00`, `${addDaysToDateOnly(today, 1)} 00:00:00`, nowLocalString(), ...scopeValues]
  );
  const r = rows[0];
  return {
    aujourdhui: Number(r.aujourdhui || 0),
    a_venir: Number(r.a_venir || 0),
    en_attente: Number(r.en_attente || 0),
  };
}

// ---------------------------------------------------------------------------
// PATCH statut - transition matrix per role
// ---------------------------------------------------------------------------

// Patient self-cancellation rule (single source of truth, reused by
// GET /me/accueil's peut_annuler): cancellable only more than 2 hours
// before the appointment start. Accepts "YYYY-MM-DD HH:mm:ss" or ISO.
export function canPatientCancel(dateDebut) {
  const startWall = String(dateDebut).replace('T', ' ');
  const twoHoursLater = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const limit = `${todayLocalString(twoHoursLater)} ${String(twoHoursLater.getHours()).padStart(2, '0')}:${String(twoHoursLater.getMinutes()).padStart(2, '0')}:${String(twoHoursLater.getSeconds()).padStart(2, '0')}`;
  return startWall > limit;
}

const TERMINAL_STATUSES = ['termine', 'annule', 'absent'];

// Each rule: from -> to, allowed roles (medecin = concerned doctor only,
// patient = own appointment only; scoping is checked before this).
const TRANSITION_RULES = [
  { from: ['en_attente'], to: 'confirme', roles: ['secretaire', 'admin', 'medecin'] },
  { from: ['en_attente', 'confirme'], to: 'annule', roles: ['secretaire', 'admin', 'medecin', 'patient'] },
  { from: ['confirme'], to: 'termine', roles: ['medecin', 'admin'] },
  { from: ['confirme'], to: 'absent', roles: ['secretaire', 'admin', 'medecin'] },
];

export async function changeStatut(id, target, viewer) {
  const row = await getRendezVousRowOr404(id);
  assertCanAccessRendezVous(row, viewer);

  const current = row.statut;
  const rule = TRANSITION_RULES.find((r) => r.from.includes(current) && r.to === target);

  if (!rule) {
    if (TERMINAL_STATUSES.includes(current)) {
      throw new ApiError(400, `Transition invalide : un rendez-vous '${current}' ne peut plus changer de statut.`);
    }
    throw new ApiError(400, `Transition invalide : '${current}' vers '${target}' n'est pas autorisée.`);
  }

  if (!rule.roles.includes(viewer.role)) {
    throw new ApiError(403, 'Accès refusé : votre rôle ne permet pas cette transition.');
  }

  if (target === 'annule' && viewer.role === 'patient' && !canPatientCancel(row.date_debut)) {
    throw new ApiError(
      400,
      'Un patient ne peut annuler un rendez-vous que plus de 2 heures avant son début.'
    );
  }

  if (target === 'absent') {
    const startWall = String(row.date_debut).replace('T', ' ');
    if (startWall >= nowLocalString()) {
      throw new ApiError(400, "Impossible de marquer un rendez-vous 'absent' avant son début.");
    }
  }

  await pool.query('UPDATE rendez_vous SET statut = ? WHERE id = ?', [target, id]);
  return getRendezVousDetail(id, viewer);
}

// ---------------------------------------------------------------------------
// PUT reporter (reschedule) - same transactional conflict rules
// ---------------------------------------------------------------------------

export async function rescheduleRendezVous(id, newDateDebutInput, viewer) {
  const parsed = parseAppointmentDateTime(newDateDebutInput);
  if (!parsed) {
    throw new ApiError(400, "Format de date invalide (ex. 2026-12-16T09:00:00).");
  }

  const connection = await pool.getConnection();
  let updatedId;
  try {
    await connection.beginTransaction();

    // Lock current row first to read medecin_id/patient_id/statut, then
    // lock the medecin row to serialize against concurrent bookings.
    const [rows] = await connection.query(
      'SELECT id, patient_id, medecin_id, statut FROM rendez_vous WHERE id = ? FOR UPDATE',
      [id]
    );
    if (rows.length === 0) {
      throw new ApiError(404, 'Rendez-vous introuvable.');
    }
    const current = rows[0];

    if (viewer.role === 'patient' && current.patient_id !== viewer.patientId) {
      throw new ApiError(403, 'Accès refusé : ce rendez-vous ne vous concerne pas.');
    }
    // medecin role is excluded at route level (403 by authorize).

    if (!['en_attente', 'confirme'].includes(current.statut)) {
      throw new ApiError(400, 'Seuls les rendez-vous en attente ou confirmés peuvent être reportés.');
    }

    const [medecinRows] = await connection.query(
      'SELECT m.id, u.actif FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE m.id = ? FOR UPDATE',
      [current.medecin_id]
    );
    if (medecinRows.length === 0) {
      throw new ApiError(404, 'Médecin introuvable.');
    }
    if (!medecinRows[0].actif) {
      throw new ApiError(400, 'Ce médecin est inactif et ne peut pas recevoir de rendez-vous.');
    }

    const slot = await resolveSlot(current.medecin_id, parsed, connection);

    const [doctorConflicts] = await connection.query(
      `SELECT id FROM rendez_vous
       WHERE medecin_id = ? AND statut <> 'annule' AND id <> ? AND date_debut < ? AND date_fin > ?
       FOR UPDATE`,
      [current.medecin_id, id, slot.wall_fin, slot.wall_debut]
    );
    if (doctorConflicts.length > 0) {
      throw new ApiError(409, "Ce créneau n'est plus disponible.");
    }

    const [patientConflicts] = await connection.query(
      `SELECT id FROM rendez_vous
       WHERE patient_id = ? AND statut <> 'annule' AND id <> ? AND date_debut < ? AND date_fin > ?
       FOR UPDATE`,
      [current.patient_id, id, slot.wall_fin, slot.wall_debut]
    );
    if (patientConflicts.length > 0) {
      throw new ApiError(409, 'Le patient a déjà un rendez-vous qui chevauche ce créneau.');
    }

    await connection.query(
      'UPDATE rendez_vous SET date_debut = ?, date_fin = ? WHERE id = ?',
      [slot.wall_debut, slot.wall_fin, id]
    );
    updatedId = id;

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  return getRendezVousDetail(updatedId, viewer);
}
