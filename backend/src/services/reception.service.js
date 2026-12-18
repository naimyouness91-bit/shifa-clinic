import { pool } from '../config/db.js';
import { addDaysToDateOnly, nowLocalString, todayLocalString } from '../utils/datetime.js';
import {
  SOLDE_PAID_SQL,
  getPaiementsResume,
  statutPaiementFor,
  toMoney,
} from './paiement.service.js';

// GET /api/reception/resume (secretaire/admin) — the reception desk cockpit
// source, in ONE HTTP request. Solde / a-encaisser / caisse are computed with
// the SAME shared fragments and functions as /paiements/resume and
// /paiements/a-encaisser (SOLDE_PAID_SQL, statutPaiementFor,
// getPaiementsResume) — never a second formula. Only non-medical fields are
// selected: no diagnostic, symptomes, traitement, notes or constantes ever
// leave this endpoint.

// Patient identity: patients row, falling back to the linked users account
// (same COALESCE pattern as the rendez-vous list).
const PATIENT_NAME_SQL = `COALESCE(pu.nom, p.nom) AS patient_nom, COALESCE(pu.prenom, p.prenom) AS patient_prenom, COALESCE(pu.telephone, p.telephone) AS patient_telephone`;

function mapAujourdhuiRow(row) {
  return {
    rendez_vous_id: row.rendez_vous_id,
    date_debut: row.date_debut,
    date_fin: row.date_fin,
    statut: row.statut,
    motif: row.motif,
    patient: {
      id: row.patient_id,
      nom: row.patient_nom,
      prenom: row.patient_prenom,
      telephone: row.patient_telephone ?? null,
    },
    medecin: {
      id: row.medecin_id,
      nom: row.medecin_nom,
      prenom: row.medecin_prenom,
      specialite: row.specialite ?? null,
    },
    consultation_id: row.consultation_id ?? null,
    tarif: toMoney(row.tarif),
    reste_a_payer:
      row.reste_a_payer === null || row.reste_a_payer === undefined
        ? null
        : toMoney(row.reste_a_payer),
  };
}

function mapDemainRow(row) {
  return {
    id: row.rendez_vous_id,
    date_debut: row.date_debut,
    date_fin: row.date_fin,
    patient: {
      id: row.patient_id,
      nom: row.patient_nom,
      prenom: row.patient_prenom,
      telephone: row.patient_telephone ?? null,
    },
    medecin: {
      id: row.medecin_id,
      nom: row.medecin_nom,
      prenom: row.medecin_prenom,
      specialite: row.specialite ?? null,
    },
  };
}

function mapAEncaisserListeRow(row) {
  const tarif = toMoney(row.tarif);
  const totalPaye = toMoney(row.total_paye);
  return {
    consultation_id: row.consultation_id,
    date_consultation: row.date_consultation,
    patient: {
      id: row.patient_id,
      nom: row.patient_nom,
      prenom: row.patient_prenom,
      telephone: row.patient_telephone ?? null,
    },
    medecin: {
      nom: row.medecin_nom,
      prenom: row.medecin_prenom,
    },
    tarif,
    reste_a_payer: toMoney(tarif - totalPaye),
    statut_calcule: statutPaiementFor(tarif, totalPaye),
  };
}

export async function getReceptionResume() {
  const today = todayLocalString();
  const tomorrow = addDaysToDateOnly(today, 1);
  const afterTomorrow = addDaysToDateOnly(tomorrow, 1);
  const now = nowLocalString();
  const todayStart = `${today} 00:00:00`;
  const tomorrowStart = `${tomorrow} 00:00:00`;
  const afterTomorrowStart = `${afterTomorrow} 00:00:00`;

  const [aujourdhuiRows, compteurRows, demainRows, modeRows, listeRows, resume] =
    await Promise.all([
      // Today's appointments (cancelled excluded), chronological.
      // SOLDE_PAID_SQL is correlated on the consultations alias `c`.
      pool.query(
        `SELECT
           r.id AS rendez_vous_id,
           DATE_FORMAT(r.date_debut, '%Y-%m-%dT%T') AS date_debut,
           DATE_FORMAT(r.date_fin, '%Y-%m-%dT%T') AS date_fin,
           r.statut,
           r.motif,
           p.id AS patient_id,
           ${PATIENT_NAME_SQL},
           m.id AS medecin_id,
           mu.nom AS medecin_nom,
           mu.prenom AS medecin_prenom,
           s.nom AS specialite,
           c.id AS consultation_id,
           m.tarif_consultation AS tarif,
           CASE WHEN r.statut = 'termine' AND c.id IS NOT NULL
             THEN (m.tarif_consultation - (${SOLDE_PAID_SQL}))
             ELSE NULL END AS reste_a_payer
         FROM rendez_vous r
         INNER JOIN patients p ON p.id = r.patient_id
         LEFT JOIN users pu ON pu.id = p.user_id
         INNER JOIN medecins m ON m.id = r.medecin_id
         INNER JOIN users mu ON mu.id = m.user_id
         LEFT JOIN specialites s ON s.id = m.specialite_id
         LEFT JOIN consultations c ON c.rendez_vous_id = r.id
         WHERE r.date_debut >= ? AND r.date_debut < ? AND r.statut <> 'annule'
         ORDER BY r.date_debut ASC, r.id ASC`,
        [todayStart, tomorrowStart]
      ),
      // One aggregate for every RDV counter (cancelled excluded).
      pool.query(
        `SELECT
           COALESCE(SUM(CASE WHEN date_debut >= ? AND date_debut < ? THEN 1 ELSE 0 END), 0) AS rdv_total,
           COALESCE(SUM(CASE WHEN date_debut >= ? AND date_debut < ? AND statut IN ('en_attente', 'confirme') AND date_fin > ? THEN 1 ELSE 0 END), 0) AS restants,
           COALESCE(SUM(CASE WHEN date_debut >= ? AND date_debut < ? AND statut = 'termine' THEN 1 ELSE 0 END), 0) AS termines,
           COALESCE(SUM(CASE WHEN date_debut >= ? AND date_debut < ? AND statut = 'absent' THEN 1 ELSE 0 END), 0) AS absents,
           COALESCE(SUM(CASE WHEN statut = 'en_attente' AND date_fin > ? THEN 1 ELSE 0 END), 0) AS a_confirmer,
           COALESCE(SUM(CASE WHEN date_debut >= ? AND date_debut < ? AND statut = 'en_attente' THEN 1 ELSE 0 END), 0) AS a_confirmer_demain,
           COALESCE(SUM(CASE WHEN date_debut >= ? AND date_debut < ? THEN 1 ELSE 0 END), 0) AS demain_total
         FROM rendez_vous
         WHERE statut <> 'annule'`,
        [
          todayStart, tomorrowStart,
          todayStart, tomorrowStart, now,
          todayStart, tomorrowStart,
          todayStart, tomorrowStart,
          now,
          tomorrowStart, afterTomorrowStart,
          tomorrowStart, afterTomorrowStart,
        ]
      ),
      // Tomorrow's unconfirmed appointments (up to 8).
      pool.query(
        `SELECT
           r.id AS rendez_vous_id,
           DATE_FORMAT(r.date_debut, '%Y-%m-%dT%T') AS date_debut,
           DATE_FORMAT(r.date_fin, '%Y-%m-%dT%T') AS date_fin,
           p.id AS patient_id,
           ${PATIENT_NAME_SQL},
           m.id AS medecin_id,
           mu.nom AS medecin_nom,
           mu.prenom AS medecin_prenom,
           s.nom AS specialite
         FROM rendez_vous r
         INNER JOIN patients p ON p.id = r.patient_id
         LEFT JOIN users pu ON pu.id = p.user_id
         INNER JOIN medecins m ON m.id = r.medecin_id
         INNER JOIN users mu ON mu.id = m.user_id
         LEFT JOIN specialites s ON s.id = m.specialite_id
         WHERE r.date_debut >= ? AND r.date_debut < ? AND r.statut = 'en_attente'
         ORDER BY r.date_debut ASC, r.id ASC
         LIMIT 8`,
        [tomorrowStart, afterTomorrowStart]
      ),
      // Cash register breakdown by payment mode (same received-status and
      // date-window rule as getPaiementsResume's encaisse_aujourdhui).
      pool.query(
        `SELECT mode_paiement, COALESCE(SUM(montant), 0) AS total, COUNT(*) AS nb
         FROM paiements
         WHERE statut IN ('paye', 'partiel') AND date_paiement >= ? AND date_paiement < ?
         GROUP BY mode_paiement`,
        [todayStart, tomorrowStart]
      ),
      // Top outstanding balances: today's first, then oldest first.
      // Same base query and balance rule as listAEncaisser.
      pool.query(
        `SELECT * FROM (
           SELECT
             c.id AS consultation_id,
             DATE_FORMAT(c.date_consultation, '%Y-%m-%dT%T') AS date_consultation,
             c.patient_id,
             COALESCE(pu.nom, p.nom) AS patient_nom,
             COALESCE(pu.prenom, p.prenom) AS patient_prenom,
             COALESCE(pu.telephone, p.telephone) AS patient_telephone,
             mu.nom AS medecin_nom,
             mu.prenom AS medecin_prenom,
             m.tarif_consultation AS tarif,
             ${SOLDE_PAID_SQL} AS total_paye
           FROM consultations c
           INNER JOIN patients p ON p.id = c.patient_id
           LEFT JOIN users pu ON pu.id = p.user_id
           INNER JOIN medecins m ON m.id = c.medecin_id
           INNER JOIN users mu ON mu.id = m.user_id
         ) sub
         WHERE (sub.tarif - sub.total_paye) > 0
         ORDER BY CASE WHEN DATE(sub.date_consultation) = ? THEN 0 ELSE 1 END ASC,
                  sub.date_consultation ASC, sub.consultation_id ASC
         LIMIT 6`,
        [today]
      ),
      // Shared KPI source of truth (/paiements/resume): nb/total of
      // a-encaisser, >90d count and today's cash totals come from here.
      getPaiementsResume(),
    ]);

  const c = compteurRows[0][0] || {};
  const parMode = { especes: 0, carte: 0, cheque: 0, virement: 0, mutuelle: 0 };
  for (const row of modeRows[0]) {
    if (row.mode_paiement in parMode) parMode[row.mode_paiement] = toMoney(row.total);
  }

  return {
    aujourdhui: aujourdhuiRows[0].map(mapAujourdhuiRow),
    compteurs: {
      rdv_total: Number(c.rdv_total || 0),
      restants: Number(c.restants || 0),
      termines: Number(c.termines || 0),
      absents: Number(c.absents || 0),
      a_confirmer: Number(c.a_confirmer || 0),
      a_confirmer_demain: Number(c.a_confirmer_demain || 0),
      demain_total: Number(c.demain_total || 0),
    },
    demain_a_confirmer: demainRows[0].map(mapDemainRow),
    caisse: {
      encaisse_aujourdhui: resume.encaisse_aujourdhui,
      nb_paiements: resume.nb_paiements_aujourdhui,
      par_mode: parMode,
    },
    a_encaisser: {
      nb: resume.nb_dossiers_a_solder,
      total: resume.total_a_encaisser,
      nb_plus_90j: resume.anciennete.sup_90j.count,
      liste: listeRows[0].map(mapAEncaisserListeRow),
    },
  };
}
