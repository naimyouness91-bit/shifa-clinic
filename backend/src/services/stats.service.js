import { pool } from '../config/db.js';
import { toMoney } from './paiement.service.js';
import { todayLocalString, addDaysToDateOnly, previousMonthSamePeriodBounds } from '../utils/datetime.js';

// Definitions (documented, used consistently below and in tests):
//  - "rendez-vous" counts EXCLUDE statut 'annule' (except rdv-par-statut,
//    which reports every status)
//  - revenue = SUM(montant) of paiements with statut IN ('paye', 'partiel')
//  - unpaid total = SUM over consultations of max(tarif - paid, 0)
// All ranges use date_debut / date_consultation / date_paiement bounds
// normalized by the zod validator to wall-clock strings.

function monthKey(year, monthIndex) {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}`;
}

function currentMonthBounds() {
  const now = new Date();
  const start = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01 00:00:00`;
  const next = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 1, 12));
  const endYear = next.getUTCFullYear();
  const endMonth = String(next.getUTCMonth() + 1).padStart(2, '0');
  return { start, endExclusive: `${endYear}-${endMonth}-01 00:00:00` };
}

// Dates here are built at UTC noon (DST-safe); always render wall midnight.
function formatWall(date) {
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(date.getUTCDate()).padStart(2, '0')} 00:00:00`;
}

async function scalar(sql, values = []) {
  const [rows] = await pool.query(sql, values);
  return rows[0];
}

// Wall-clock strings ("YYYY-MM-DD HH:mm:ss") <-> epoch ms via UTC
// components, so period arithmetic never depends on the server timezone.
function wallToMs(wall) {
  const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})$/.exec(wall ?? '');
  if (!m) return null;
  return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6]));
}

function msToWall(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`;
}

// Metrics of [start, endExclusive) for the period endpoint. Definitions:
//  - revenus: paiements paye/partiel by date_paiement (see header)
//  - consultations: by date_consultation
//  - nouveaux_patients: patients.created_at in range
//  - rdv_total: ALL rendez_vous in range (every statut); the *_termines /
//    *_absents / *_annules fields split it by statut. Rates built from
//    those fields exclude en_attente/confirme (future/pending) by design.
async function fetchPeriodeMetrics(start, endExclusive) {
  const [revenus, consultations, nouveauxPatients, rdv] = await Promise.all([
    scalar(
      "SELECT COALESCE(SUM(montant), 0) AS total FROM paiements WHERE statut IN ('paye', 'partiel') AND date_paiement >= ? AND date_paiement < ?",
      [start, endExclusive]
    ),
    scalar('SELECT COUNT(*) AS total FROM consultations WHERE date_consultation >= ? AND date_consultation < ?', [
      start,
      endExclusive,
    ]),
    scalar('SELECT COUNT(*) AS total FROM patients WHERE created_at >= ? AND created_at < ?', [start, endExclusive]),
    scalar(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN statut = 'termine' THEN 1 ELSE 0 END), 0) AS termines,
              COALESCE(SUM(CASE WHEN statut = 'absent' THEN 1 ELSE 0 END), 0) AS absents,
              COALESCE(SUM(CASE WHEN statut = 'annule' THEN 1 ELSE 0 END), 0) AS annules
       FROM rendez_vous
       WHERE date_debut >= ? AND date_debut < ?`,
      [start, endExclusive]
    ),
  ]);

  return {
    revenus: toMoney(revenus.total),
    consultations: Number(consultations.total),
    nouveaux_patients: Number(nouveauxPatients.total),
    rdv_total: Number(rdv.total),
    rdv_termines: Number(rdv.termines || 0),
    rdv_absents: Number(rdv.absents || 0),
    rdv_annules: Number(rdv.annules || 0),
  };
}

// GET /api/stats/periode — current period vs the previous period of equal
// length (inclusive bounds as normalized by the validator).
export async function getPeriode({ date_debut, date_fin }) {
  const startMs = wallToMs(date_debut);
  const endExclusiveMs = wallToMs(date_fin) + 1000; // inclusive -> exclusive
  const lengthMs = endExclusiveMs - startMs;
  const prevStartMs = startMs - lengthMs;
  const prevEndExclusiveMs = startMs;

  const [actuelle, precedente] = await Promise.all([
    fetchPeriodeMetrics(date_debut, msToWall(endExclusiveMs)),
    fetchPeriodeMetrics(msToWall(prevStartMs), msToWall(prevEndExclusiveMs)),
  ]);

  return {
    periode_actuelle: actuelle,
    periode_precedente: precedente,
    bornes: {
      actuelle: { date_debut, date_fin },
      precedente: { date_debut: msToWall(prevStartMs), date_fin: msToWall(prevEndExclusiveMs - 1000) },
    },
  };
}

const FREQUENTATION_JOURS_FR = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];
const FREQUENTATION_HEURES = [8, 9, 10, 11, 12, 13, 14, 15, 16, 17];

// GET /api/stats/frequentation — non-cancelled rendez_vous per weekday
// (WEEKDAY(): 0 = lundi … 6 = dimanche) and per starting hour (08–17).
// Dense grid: every jour × heure combination is returned (0-filled).
export async function getFrequentation({ date_debut, date_fin }) {
  const [rows] = await pool.query(
    `SELECT WEEKDAY(date_debut) AS jour, HOUR(date_debut) AS heure, COUNT(*) AS total
     FROM rendez_vous
     WHERE statut <> 'annule' AND date_debut >= ? AND date_debut <= ? AND HOUR(date_debut) BETWEEN 8 AND 17
     GROUP BY jour, heure`,
    [date_debut, date_fin]
  );
  const byKey = new Map(rows.map((r) => [`${r.jour}-${r.heure}`, Number(r.total)]));

  const frequentation = [];
  for (let jour = 0; jour < 7; jour++) {
    for (const heure of FREQUENTATION_HEURES) {
      frequentation.push({
        jour,
        jour_nom: FREQUENTATION_JOURS_FR[jour],
        heure,
        total: byKey.get(`${jour}-${heure}`) ?? 0,
      });
    }
  }

  return { heures: FREQUENTATION_HEURES, jours: FREQUENTATION_JOURS_FR, frequentation };
}

export async function getOverview() {
  const today = todayLocalString();
  const tomorrow = addDaysToDateOnly(today, 1);
  const month = currentMonthBounds();

  const patients = await scalar('SELECT COUNT(*) AS total FROM patients');
  const medecins = await scalar(
    'SELECT COUNT(*) AS total FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE u.actif = 1'
  );
  const rdvToday = await scalar(
    "SELECT COUNT(*) AS total FROM rendez_vous WHERE date_debut >= ? AND date_debut < ? AND statut <> 'annule'",
    [`${today} 00:00:00`, `${tomorrow} 00:00:00`]
  );
  const rdvMonth = await scalar(
    "SELECT COUNT(*) AS total FROM rendez_vous WHERE date_debut >= ? AND date_debut < ? AND statut <> 'annule'",
    [month.start, month.endExclusive]
  );
  const consultationsMonth = await scalar(
    'SELECT COUNT(*) AS total FROM consultations WHERE date_consultation >= ? AND date_consultation < ?',
    [month.start, month.endExclusive]
  );
  const revenueMonth = await scalar(
    "SELECT COALESCE(SUM(montant), 0) AS total FROM paiements WHERE statut IN ('paye', 'partiel') AND date_paiement >= ? AND date_paiement < ?",
    [month.start, month.endExclusive]
  );
  const prevSamePeriod = previousMonthSamePeriodBounds();
  const revenuePrevSamePeriod = await scalar(
    "SELECT COALESCE(SUM(montant), 0) AS total FROM paiements WHERE statut IN ('paye', 'partiel') AND date_paiement >= ? AND date_paiement < ?",
    [prevSamePeriod.start, prevSamePeriod.endExclusive]
  );
  const unpaid = await scalar(
    `SELECT COALESCE(SUM(GREATEST(
        m.tarif_consultation - COALESCE((
          SELECT SUM(p.montant) FROM paiements p
          WHERE p.consultation_id = c.id AND p.statut IN ('paye', 'partiel')
        ), 0), 0)), 0) AS total
     FROM consultations c
     INNER JOIN medecins m ON m.id = c.medecin_id`
  );
  const newPatients = await scalar(
    'SELECT COUNT(*) AS total FROM patients WHERE created_at >= ? AND created_at < ?',
    [month.start, month.endExclusive]
  );

  return {
    total_patients: patients.total,
    total_medecins: medecins.total,
    medecins_actifs: medecins.total,
    rendez_vous_aujourdhui: rdvToday.total,
    rendez_vous_ce_mois: rdvMonth.total,
    consultations_ce_mois: consultationsMonth.total,
    revenus_ce_mois: toMoney(revenueMonth.total),
    revenus_mois_precedent_meme_periode: toMoney(revenuePrevSamePeriod.total),
    total_impaye: toMoney(unpaid.total),
    nouveaux_patients_ce_mois: newPatients.total,
  };
}

export async function getRevenusMensuels(moisCount) {
  const now = new Date();
  const startDate = new Date(Date.UTC(now.getFullYear(), now.getMonth() - (moisCount - 1), 1, 12));
  const startWall = `${startDate.getUTCFullYear()}-${String(startDate.getUTCMonth() + 1).padStart(2, '0')}-01 00:00:00`;
  const endDate = new Date(Date.UTC(now.getFullYear(), now.getMonth() + 1, 1, 12));
  const endWall = `${endDate.getUTCFullYear()}-${String(endDate.getUTCMonth() + 1).padStart(2, '0')}-01 00:00:00`;

  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(date_paiement, '%Y-%m') AS mois, COALESCE(SUM(montant), 0) AS total
     FROM paiements
     WHERE statut IN ('paye', 'partiel') AND date_paiement >= ? AND date_paiement < ?
     GROUP BY mois`,
    [startWall, endWall]
  );

  const byMonth = new Map(rows.map((r) => [r.mois, toMoney(r.total)]));

  // Fill gaps with 0 for every month in the window.
  const revenus = [];
  for (let i = 0; i < moisCount; i++) {
    const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() - (moisCount - 1) + i, 1, 12));
    const key = monthKey(d.getUTCFullYear(), d.getUTCMonth());
    revenus.push({ mois: key, total: byMonth.get(key) ?? 0 });
  }

  return { revenus_mensuels: revenus };
}

export async function getConsultationsParMedecin({ date_debut, date_fin }) {
  const consultationConditions = [];
  const values = [];
  if (date_debut) {
    consultationConditions.push('c.date_consultation >= ?');
    values.push(date_debut);
  }
  if (date_fin) {
    consultationConditions.push('c.date_consultation <= ?');
    values.push(date_fin);
  }
  const onConsultation = consultationConditions.length > 0
    ? `AND ${consultationConditions.join(' AND ')}`
    : '';

  const [rows] = await pool.query(
    `SELECT
       m.id AS medecin_id,
       u.nom,
       u.prenom,
       s.nom AS specialite,
       COUNT(DISTINCT c.id) AS consultations,
       COALESCE(SUM(p.montant), 0) AS revenue
     FROM medecins m
     INNER JOIN users u ON u.id = m.user_id
     LEFT JOIN specialites s ON s.id = m.specialite_id
     LEFT JOIN consultations c ON c.medecin_id = m.id ${onConsultation}
     LEFT JOIN paiements p ON p.consultation_id = c.id AND p.statut IN ('paye', 'partiel')
     GROUP BY m.id, u.nom, u.prenom, s.nom
     ORDER BY u.nom ASC, u.prenom ASC`,
    values
  );

  return {
    medecins: rows.map((r) => ({
      medecin_id: r.medecin_id,
      nom: r.nom,
      prenom: r.prenom,
      specialite: r.specialite,
      consultations: r.consultations,
      revenue: toMoney(r.revenue),
    })),
  };
}

const ALL_STATUTS = ['en_attente', 'confirme', 'annule', 'termine', 'absent'];

export async function getRdvParStatut({ date_debut, date_fin }) {
  const conditions = [];
  const values = [];
  if (date_debut) {
    conditions.push('date_debut >= ?');
    values.push(date_debut);
  }
  if (date_fin) {
    conditions.push('date_debut <= ?');
    values.push(date_fin);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [rows] = await pool.query(
    `SELECT statut, COUNT(*) AS total FROM rendez_vous ${where} GROUP BY statut`,
    values
  );
  const byStatut = new Map(rows.map((r) => [r.statut, r.total]));

  return {
    rdv_par_statut: ALL_STATUTS.map((statut) => ({ statut, total: byStatut.get(statut) ?? 0 })),
  };
}

export async function getRdvParJour(joursCount) {
  const today = todayLocalString();
  const startDate = addDaysToDateOnly(today, -(joursCount - 1));
  const endExclusive = addDaysToDateOnly(today, 1);

  const [rows] = await pool.query(
    `SELECT DATE_FORMAT(date_debut, '%Y-%m-%d') AS jour, COUNT(*) AS total
     FROM rendez_vous
     WHERE date_debut >= ? AND date_debut < ? AND statut <> 'annule'
     GROUP BY jour`,
    [`${startDate} 00:00:00`, `${endExclusive} 00:00:00`]
  );
  const byDay = new Map(rows.map((r) => [r.jour, r.total]));

  const result = [];
  for (let i = 0; i < joursCount; i++) {
    const jour = addDaysToDateOnly(startDate, i);
    result.push({ date: jour, jour, total: byDay.get(jour) ?? 0 });
  }

  return { rdv_par_jour: result };
}

export async function getTopSpecialites({ date_debut, date_fin } = {}) {
  const consultationConditions = [];
  const values = [];
  if (date_debut) {
    consultationConditions.push('c.date_consultation >= ?');
    values.push(date_debut);
  }
  if (date_fin) {
    consultationConditions.push('c.date_consultation <= ?');
    values.push(date_fin);
  }
  const onConsultation = consultationConditions.length > 0
    ? `AND ${consultationConditions.join(' AND ')}`
    : '';

  const [rows] = await pool.query(
    `SELECT
       s.id AS specialite_id,
       s.nom AS specialite,
       COUNT(c.id) AS consultations
     FROM specialites s
     LEFT JOIN medecins m ON m.specialite_id = s.id
     LEFT JOIN consultations c ON c.medecin_id = m.id ${onConsultation}
     GROUP BY s.id, s.nom
     ORDER BY consultations DESC, s.nom ASC`,
    values
  );

  return {
    specialites: rows.map((r) => ({
      specialite_id: r.specialite_id,
      specialite: r.specialite,
      consultations: r.consultations,
    })),
  };
}

// GET /api/stats/medecin - same kind of numbers, own doctor only.
export async function getMedecinStats(medecinId) {
  const today = todayLocalString();
  const tomorrow = addDaysToDateOnly(today, 1);
  const month = currentMonthBounds();

  const rdvToday = await scalar(
    "SELECT COUNT(*) AS total FROM rendez_vous WHERE medecin_id = ? AND date_debut >= ? AND date_debut < ? AND statut <> 'annule'",
    [medecinId, `${today} 00:00:00`, `${tomorrow} 00:00:00`]
  );
  const consultationsMonth = await scalar(
    'SELECT COUNT(*) AS total FROM consultations WHERE medecin_id = ? AND date_consultation >= ? AND date_consultation < ?',
    [medecinId, month.start, month.endExclusive]
  );
  const revenueMonth = await scalar(
    `SELECT COALESCE(SUM(p.montant), 0) AS total
     FROM paiements p
     INNER JOIN consultations c ON c.id = p.consultation_id
     WHERE c.medecin_id = ? AND p.statut IN ('paye', 'partiel') AND p.date_paiement >= ? AND p.date_paiement < ?`,
    [medecinId, month.start, month.endExclusive]
  );
  const patientsMonth = await scalar(
    'SELECT COUNT(DISTINCT patient_id) AS total FROM consultations WHERE medecin_id = ? AND date_consultation >= ? AND date_consultation < ?',
    [medecinId, month.start, month.endExclusive]
  );
  const patientsTotal = await scalar(
    'SELECT COUNT(DISTINCT patient_id) AS total FROM consultations WHERE medecin_id = ?',
    [medecinId]
  );

  return {
    medecin_id: medecinId,
    rendez_vous_aujourdhui: rdvToday.total,
    consultations_ce_mois: consultationsMonth.total,
    revenus_ce_mois: toMoney(revenueMonth.total),
    patients_vus_ce_mois: patientsMonth.total,
    patients_vus: patientsTotal.total,
  };
}
