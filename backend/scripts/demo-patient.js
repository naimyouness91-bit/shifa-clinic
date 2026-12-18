// Demo "accueil patient" generator (development only).
// Usage: npm run demo:patient [-- --email=patient1@test.ma]
//        (default: patient1@test.ma; run after db:init + seed [+ seed:demo])
//
// Creates, for that patient only:
//   - one CONFIRME appointment in 2 working days and one EN_ATTENTE
//     appointment in 9 working days, with médecins the patient has already
//     seen (fallback: first active médecins), respecting horaires_medecin,
//     slot durations and the no-overlap rule;
//   - ensures one past consultation of the patient carries a PARTIAL
//     balance, so the "Solde à régler" card shows a real amount.
// Idempotent: only its own rows (motif "DÉMO PATIENT ACCUEIL…", and the
// partial-payment reference "DÉMO-PATIENT") are replaced; on re-run the
// already-partial consultation is left untouched. Refuses production.
import { pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import {
  addDaysToDateOnly,
  minutesToTime,
  timeToMinutes,
  todayLocalString,
  weekdayFrFromDateOnly,
} from '../src/utils/datetime.js';

if (env.nodeEnv === 'production') {
  console.error('REFUSED: demo:patient est une fixture de développement et ne doit pas tourner en production.');
  process.exit(1);
}

const MOTIF_PREFIX = 'DÉMO PATIENT ACCUEIL';
const REF_PARTIEL = 'DÉMO-PATIENT';

function parseEmailArg() {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i].startsWith('--email=')) return args[i].slice('--email='.length);
    if (args[i] === '--email' && args[i + 1]) return args[i + 1];
  }
  return 'patient1@test.ma';
}

function wall(dateOnly, minutes) {
  return `${dateOnly} ${minutesToTime(minutes)}:00`;
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

async function main() {
  const email = parseEmailArg();
  const today = todayLocalString();

  const [userRows] = await pool.query(
    `SELECT u.id AS user_id, p.id AS patient_id, p.nom, p.prenom
     FROM users u INNER JOIN patients p ON p.user_id = u.id
     WHERE u.email = ? LIMIT 1`,
    [email]
  );
  if (userRows.length === 0) {
    console.error(`Patient introuvable pour l'e-mail ${email} (compte lié requis). Lancez d'abord db:init + seed.`);
    process.exit(1);
  }
  const patient = userRows[0];
  const patientId = patient.patient_id;

  const [secretaireRows] = await pool.query(
    "SELECT id FROM users WHERE email = 'secretaire@clinique.ma' LIMIT 1"
  );
  const secretaireId = secretaireRows[0]?.id ?? null;

  // Doctors the patient already saw (most recent first), active first.
  const [habituelRows] = await pool.query(
    `SELECT m.id AS medecin_id, u.actif
     FROM consultations c
     INNER JOIN medecins m ON m.id = c.medecin_id
     INNER JOIN users u ON u.id = m.user_id
     WHERE c.patient_id = ?
     GROUP BY m.id, u.actif
     ORDER BY MAX(c.date_consultation) DESC, m.id ASC`,
    [patientId]
  );
  let medecinIds = habituelRows.filter((r) => r.actif).map((r) => r.medecin_id);
  if (medecinIds.length === 0) {
    const [activeRows] = await pool.query(
      `SELECT m.id AS medecin_id FROM medecins m INNER JOIN users u ON u.id = m.user_id
       WHERE u.actif = 1 ORDER BY m.id ASC`
    );
    medecinIds = activeRows.map((r) => r.medecin_id);
    console.log('Aucun médecin déjà consulté : utilisation des premiers médecins actifs.');
  }
  if (medecinIds.length === 0) {
    console.error('Aucun médecin actif disponible.');
    process.exit(1);
  }

  // 1) Remove only this script's own appointment rows (idempotency).
  //    Their consultations/paiements go with the explicit deletes below.
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    await conn.query(
      `DELETE pa FROM paiements pa
       INNER JOIN consultations c ON c.id = pa.consultation_id
       INNER JOIN rendez_vous r ON r.id = c.rendez_vous_id
       WHERE r.motif LIKE ?`,
      [`${MOTIF_PREFIX}%`]
    );
    await conn.query(
      `DELETE ol FROM ordonnance_lignes ol
       INNER JOIN ordonnances o ON o.id = ol.ordonnance_id
       INNER JOIN consultations c ON c.id = o.consultation_id
       INNER JOIN rendez_vous r ON r.id = c.rendez_vous_id
       WHERE r.motif LIKE ?`,
      [`${MOTIF_PREFIX}%`]
    );
    await conn.query(
      `DELETE o FROM ordonnances o
       INNER JOIN consultations c ON c.id = o.consultation_id
       INNER JOIN rendez_vous r ON r.id = c.rendez_vous_id
       WHERE r.motif LIKE ?`,
      [`${MOTIF_PREFIX}%`]
    );
    await conn.query(
      `DELETE c FROM consultations c
       INNER JOIN rendez_vous r ON r.id = c.rendez_vous_id
       WHERE r.motif LIKE ?`,
      [`${MOTIF_PREFIX}%`]
    );
    await conn.query('DELETE FROM rendez_vous WHERE motif LIKE ?', [`${MOTIF_PREFIX}%`]);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  // 2) Existing appointments of the candidate doctors + this patient
  //    (next 30 days) to respect the no-overlap rule.
  const horizon = addDaysToDateOnly(today, 30);
  const [existingRows] = await pool.query(
    `SELECT patient_id, medecin_id,
            DATE_FORMAT(date_debut, '%Y-%m-%d %H:%i:%s') AS date_debut,
            DATE_FORMAT(date_fin, '%Y-%m-%d %H:%i:%s') AS date_fin
     FROM rendez_vous
     WHERE statut <> 'annule' AND date_debut >= ? AND date_debut < ?`,
    [`${today} 00:00:00`, `${addDaysToDateOnly(horizon, 1)} 00:00:00`]
  );
  const isFree = (medecinId, debut, fin, extra = []) =>
    !existingRows.concat(extra).some(
      (r) => r.medecin_id === medecinId && overlaps(debut, fin, r.date_debut, r.date_fin)
    ) && !existingRows.concat(extra).some(
      (r) => r.patient_id === patientId && overlaps(debut, fin, r.date_debut, r.date_fin)
    );

  // First free slot of a medecin on the Nth working day (days on which the
  // medecin actually works, counted from tomorrow).
  async function slotOnWorkingDay(medecinId, targetWorkingDay) {
    const [horaireRows] = await pool.query(
      'SELECT jour_semaine, heure_debut, heure_fin, duree_creneau_minutes FROM horaires_medecin WHERE medecin_id = ? ORDER BY heure_debut ASC',
      [medecinId]
    );
    if (horaireRows.length === 0) return null;
    let worked = 0;
    for (let offset = 1; offset <= 45; offset++) {
      const dateOnly = addDaysToDateOnly(today, offset);
      const jour = weekdayFrFromDateOnly(dateOnly);
      const dayRows = horaireRows.filter((h) => h.jour_semaine === jour);
      if (dayRows.length === 0) continue;
      worked += 1;
      if (worked < targetWorkingDay) continue;
      for (const h of dayRows) {
        const duration = Number(h.duree_creneau_minutes) || 30;
        for (let t = timeToMinutes(h.heure_debut); t + duration <= timeToMinutes(h.heure_fin); t += duration) {
          const debut = wall(dateOnly, t);
          const fin = wall(dateOnly, t + duration);
          if (isFree(medecinId, debut, fin)) return { medecin_id: medecinId, debut, fin };
        }
      }
      return null; // worked the target day but no free slot
    }
    return null;
  }

  const created = [];
  const targets = [
    { medecin_id: medecinIds[0], workingDay: 2, statut: 'confirme', suffixe: 'suivi confirmé' },
    {
      medecin_id: medecinIds[1] ?? medecinIds[0],
      workingDay: 9,
      statut: 'en_attente',
      suffixe: 'suivi à confirmer',
    },
  ];
  const planned = [];
  for (const target of targets) {
    const slot = await slotOnWorkingDay(target.medecin_id, target.workingDay);
    if (!slot) {
      console.error(
        `Aucun créneau libre pour le médecin #${target.medecin_id} dans ${target.workingDay} jours ouvrés.`
      );
      process.exit(1);
    }
    if (!isFree(slot.medecin_id, slot.debut, slot.fin, planned)) {
      console.error('Conflit de créneau détecté pendant la planification.');
      process.exit(1);
    }
    const entry = { ...slot, statut: target.statut, suffixe: target.suffixe };
    planned.push(entry);
    created.push(entry);
  }

  const conn2 = await pool.getConnection();
  try {
    await conn2.beginTransaction();
    for (const entry of created) {
      await conn2.query(
        'INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [patientId, entry.medecin_id, entry.debut, entry.fin, `${MOTIF_PREFIX} · ${entry.suffixe}`, entry.statut, secretaireId]
      );
    }
    await conn2.commit();
  } catch (error) {
    await conn2.rollback();
    throw error;
  } finally {
    conn2.release();
  }

  // 3) Ensure one past consultation has a partial balance.
  const [consultationRows] = await pool.query(
    `SELECT c.id, c.medecin_id, DATE_FORMAT(c.date_consultation, '%Y-%m-%d %H:%i:%s') AS date_consultation,
            m.tarif_consultation AS tarif,
            (SELECT COALESCE(SUM(p.montant), 0) FROM paiements p
             WHERE p.consultation_id = c.id AND p.statut IN ('paye', 'partiel')) AS total_paye
     FROM consultations c
     INNER JOIN medecins m ON m.id = c.medecin_id
     WHERE c.patient_id = ? AND c.date_consultation <= NOW()
     ORDER BY c.date_consultation DESC, c.id DESC`,
    [patientId]
  );

  let soldeMessage;
  if (consultationRows.length === 0) {
    soldeMessage = 'aucune consultation passée — solde non ajusté (historique vide)';
  } else {
    const partial = consultationRows.find((c) => {
      const reste = Number(c.tarif) - Number(c.total_paye);
      return reste > 0 && Number(c.total_paye) > 0;
    });
    const unpaid = consultationRows.find((c) => Number(c.tarif) - Number(c.total_paye) >= Number(c.tarif) && Number(c.tarif) > 0);
    if (partial) {
      soldeMessage = `consultation #${partial.id} déjà partiellement soldée (reste ${Number(partial.tarif) - Number(partial.total_paye)})`;
    } else if (unpaid) {
      const montant = Math.round((Number(unpaid.tarif) / 2) * 100) / 100;
      const datePaiement = unpaid.date_consultation;
      await pool.query(
        'INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, reference, encaisse_par) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [unpaid.id, montant, 'especes', 'partiel', datePaiement, REF_PARTIEL, secretaireId]
      );
      soldeMessage = `consultation #${unpaid.id} : paiement partiel de ${montant} ajouté (référence ${REF_PARTIEL})`;
    } else {
      // Everything is fully paid: convert the latest consultation to a
      // partial balance (demo presentation guarantee; idempotent after).
      const latest = consultationRows[0];
      const montant = Math.round((Number(latest.tarif) / 2) * 100) / 100;
      await pool.query('DELETE FROM paiements WHERE consultation_id = ?', [latest.id]);
      await pool.query(
        'INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, reference, encaisse_par) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [latest.id, montant, 'especes', 'partiel', latest.date_consultation, REF_PARTIEL, secretaireId]
      );
      soldeMessage = `consultation #${latest.id} : convertie en paiement partiel de ${montant} (référence ${REF_PARTIEL})`;
    }
  }

  console.log(`Démo patient prête pour ${email} (patient #${patientId} — ${patient.prenom} ${patient.nom}).`);
  for (const entry of created) {
    console.log(`  RDV ${entry.statut.padEnd(10)} ${entry.debut} → ${entry.fin} (médecin #${entry.medecin_id})`);
  }
  console.log(`  Solde : ${soldeMessage}`);
}

main()
  .catch((error) => {
    console.error('demo:patient FAILED:', error.code || '', error.message);
    console.error('Check: MySQL running? Run "npm run db:init" then "npm run seed" first.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
