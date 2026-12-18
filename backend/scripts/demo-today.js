// Demo "accueil du jour" generator (development only).
// Usage: npm run demo:today   (after: npm run db:init && npm run seed [&& npm run seed:demo])
//
// Rebuilds ONLY today's and tomorrow's demo appointments (rows marked with
// the "DÉMO ACCUEIL" motif prefix) relative to the current time, so the
// secretaire dashboard looks alive at any hour:
//   - 2 finished earlier today (one fully paid, one unpaid, both with a
//     consultation; the paid one also gets a simple ordonnance),
//   - 1 in progress at the anchor slot,
//   - 3 upcoming later today (2 confirme, 1 en_attente),
//   - 5 tomorrow (3 en_attente, 2 confirme).
// The anchor is the working slot closest to now that satisfies all of the
// above within horaires_medecin (slot durations, no overlaps with existing
// rendez_vous for the same medecin or patient). Re-running replaces only
// its own rows; other dates and other appointments are never touched.
// Refuses production. If nobody works today, prints a clear message and
// exits non-zero. No schema change.
import { pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import {
  addDaysToDateOnly,
  minutesToTime,
  nowLocalString,
  timeToMinutes,
  todayLocalString,
  weekdayFrFromDateOnly,
} from '../src/utils/datetime.js';

if (env.nodeEnv === 'production') {
  console.error('REFUSED: demo:today est une fixture de développement et ne doit pas tourner en production.');
  process.exit(1);
}

const MOTIF_PREFIX = 'DÉMO ACCUEIL';

function wall(dateOnly, minutes) {
  return `${dateOnly} ${minutesToTime(minutes)}:00`;
}

function overlaps(aStart, aEnd, bStart, bEnd) {
  return aStart < bEnd && bStart < aEnd;
}

// Expand horaires_medecin rows into concrete slots for a given date.
function slotsForDate(dateOnly, horairesByMedecin) {
  const jour = weekdayFrFromDateOnly(dateOnly);
  const slots = [];
  for (const [medecinId, rows] of horairesByMedecin) {
    const seen = new Set();
    for (const h of rows.filter((r) => r.jour_semaine === jour)) {
      const duration = Number(h.duree_creneau_minutes) || 30;
      for (let t = timeToMinutes(h.heure_debut); t + duration <= timeToMinutes(h.heure_fin); t += duration) {
        const key = `${medecinId}|${t}`;
        if (seen.has(key)) continue;
        seen.add(key);
        slots.push({
          medecin_id: medecinId,
          debut: wall(dateOnly, t),
          fin: wall(dateOnly, t + duration),
        });
      }
    }
  }
  slots.sort((a, b) => a.debut.localeCompare(b.debut) || a.medecin_id - b.medecin_id);
  return slots;
}

async function main() {
  const today = todayLocalString();
  const tomorrow = addDaysToDateOnly(today, 1);
  const jourToday = weekdayFrFromDateOnly(today);
  const now = nowLocalString();

  const [horairesRows] = await pool.query(
    'SELECT medecin_id, jour_semaine, heure_debut, heure_fin, duree_creneau_minutes FROM horaires_medecin ORDER BY medecin_id ASC, heure_debut ASC'
  );
  const horairesByMedecin = new Map();
  for (const h of horairesRows) {
    if (!horairesByMedecin.has(h.medecin_id)) horairesByMedecin.set(h.medecin_id, []);
    horairesByMedecin.get(h.medecin_id).push(h);
  }
  const workingToday = horairesRows.filter((h) => h.jour_semaine === jourToday);
  if (horairesByMedecin.size === 0 || workingToday.length === 0) {
    console.error(
      `Aucun médecin ne travaille aujourd'hui (${jourToday} ${today}) : horaires introuvables pour ce jour. ` +
      'Relancez un jour ouvré ou après seed:demo.'
    );
    process.exit(1);
  }

  // 1) Remove only this script's own rows (idempotency), in one transaction.
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query(
      `DELETE pa FROM paiements pa
       INNER JOIN consultations c ON c.id = pa.consultation_id
       INNER JOIN rendez_vous r ON r.id = c.rendez_vous_id
       WHERE r.motif LIKE ?`,
      [`${MOTIF_PREFIX}%`]
    );
    await connection.query(
      `DELETE ol FROM ordonnance_lignes ol
       INNER JOIN ordonnances o ON o.id = ol.ordonnance_id
       INNER JOIN consultations c ON c.id = o.consultation_id
       INNER JOIN rendez_vous r ON r.id = c.rendez_vous_id
       WHERE r.motif LIKE ?`,
      [`${MOTIF_PREFIX}%`]
    );
    await connection.query(
      `DELETE o FROM ordonnances o
       INNER JOIN consultations c ON c.id = o.consultation_id
       INNER JOIN rendez_vous r ON r.id = c.rendez_vous_id
       WHERE r.motif LIKE ?`,
      [`${MOTIF_PREFIX}%`]
    );
    await connection.query(
      `DELETE c FROM consultations c
       INNER JOIN rendez_vous r ON r.id = c.rendez_vous_id
       WHERE r.motif LIKE ?`,
      [`${MOTIF_PREFIX}%`]
    );
    await connection.query('DELETE FROM rendez_vous WHERE motif LIKE ?', [`${MOTIF_PREFIX}%`]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  // 2) Existing appointments (today + tomorrow, cancelled excluded) and
  //    tariffs / patients / staff for assignments.
  const [existingRows] = await pool.query(
    `SELECT patient_id, medecin_id,
            DATE_FORMAT(date_debut, '%Y-%m-%d %H:%i:%s') AS date_debut,
            DATE_FORMAT(date_fin, '%Y-%m-%d %H:%i:%s') AS date_fin
     FROM rendez_vous
     WHERE date_debut >= ? AND date_debut < ? AND statut <> 'annule'`,
    [`${today} 00:00:00`, `${addDaysToDateOnly(tomorrow, 1)} 00:00:00`]
  );
  const [tarifRows] = await pool.query('SELECT id, tarif_consultation FROM medecins ORDER BY id ASC');
  const tarifByMedecin = new Map(tarifRows.map((r) => [r.id, Number(r.tarif_consultation)]));
  const [patientRows] = await pool.query('SELECT id FROM patients ORDER BY id ASC');
  const [secretaireRows] = await pool.query(
    "SELECT id FROM users WHERE email = 'secretaire@clinique.ma' LIMIT 1"
  );
  const createdBy = secretaireRows[0]?.id ?? null;

  const doctorFree = (slot, extra = []) =>
    !existingRows.concat(extra).some(
      (r) => r.medecin_id === slot.medecin_id && overlaps(slot.debut, slot.fin, r.debut ?? r.date_debut, r.fin ?? r.date_fin)
    );
  const patientFree = (patientId, slot, extra = []) =>
    !existingRows.concat(extra).some(
      (r) => r.patient_id === patientId && overlaps(slot.debut, slot.fin, r.debut ?? r.date_debut, r.fin ?? r.date_fin)
    );

  // Assign distinct patients (rotation) free at each chosen slot.
  let patientCursor = 0;
  function assignPatients(slots) {
    const assigned = [];
    const used = [];
    for (const slot of slots) {
      let found = null;
      for (let i = 0; i < patientRows.length; i++) {
        const candidate = patientRows[(patientCursor + i) % patientRows.length];
        if (patientFree(candidate.id, slot, used)) {
          found = candidate.id;
          patientCursor = (patientCursor + i + 1) % patientRows.length;
          break;
        }
      }
      if (found === null) return null;
      const entry = { ...slot, patient_id: found };
      assigned.push(entry);
      used.push(entry);
    }
    return assigned;
  }

  // 3) Pick the anchor: working slot closest to now that still allows
  //    2 finished + 1 in progress + 3 upcoming today.
  const todaySlots = slotsForDate(today, horairesByMedecin);
  const candidateStarts = [...new Set(todaySlots.map((s) => s.debut))].sort();
  const candidates = candidateStarts.map((start) => {
    const slot = todaySlots.find((s) => s.debut === start && doctorFree(s));
    if (!slot) return null;
    const startMinutes = timeToMinutes(start.slice(11, 16));
    const anchor = wall(today, startMinutes + 15);
    if (anchor >= slot.fin) return null;
    return { slot, anchor };
  }).filter(Boolean);
  candidates.sort(
    (a, b) => Math.abs(new Date(a.anchor.replace(' ', 'T')) - new Date(now.replace(' ', 'T')))
      - Math.abs(new Date(b.anchor.replace(' ', 'T')) - new Date(now.replace(' ', 'T')))
      || a.anchor.localeCompare(b.anchor)
  );

  let plan = null;
  for (const { slot: inProgress, anchor } of candidates) {
    const freeSlots = todaySlots.filter((s) => doctorFree(s));
    const finished = freeSlots.filter((s) => s.fin <= anchor).slice(0, 2);
    if (finished.length < 2) continue;
    const upcoming = freeSlots.filter((s) => s.debut >= inProgress.fin).slice(0, 3);
    if (upcoming.length < 3) continue;
    const ordered = [...finished, inProgress, ...upcoming];
    // No two chosen slots may overlap for the same medecin.
    let clash = false;
    for (let i = 0; i < ordered.length && !clash; i++) {
      for (let j = i + 1; j < ordered.length; j++) {
        if (ordered[i].medecin_id === ordered[j].medecin_id
          && overlaps(ordered[i].debut, ordered[i].fin, ordered[j].debut, ordered[j].fin)) {
          clash = true;
          break;
        }
      }
    }
    if (clash) continue;
    const withPatients = assignPatients(ordered);
    if (!withPatients) continue;
    plan = {
      anchor,
      finished: withPatients.slice(0, 2),
      inProgress: withPatients[2],
      upcoming: withPatients.slice(3),
    };
    break;
  }

  if (!plan) {
    console.error(
      `Aucun créneau ne permet de reconstruire la journée démo aujourd'hui (${jourToday} ${today}) ` +
      'avec 2 rendez-vous terminés, 1 en cours et 3 à venir dans les horaires existants.'
    );
    process.exit(1);
  }

  // Tomorrow: first 5 free slots (3 en_attente then 2 confirme).
  const tomorrowSlotsAll = slotsForDate(tomorrow, horairesByMedecin).filter((s) => doctorFree(s));
  const tomorrowChosen = tomorrowSlotsAll.slice(0, 5);
  const tomorrowWithPatients = tomorrowChosen.length > 0 ? assignPatients(tomorrowChosen) : [];
  if (tomorrowChosen.length > 0 && !tomorrowWithPatients) {
    console.error('Patients disponibles insuffisants pour les rendez-vous de demain.');
    process.exit(1);
  }
  if (tomorrowChosen.length < 5) {
    console.log(`Attention : seulement ${tomorrowChosen.length} créneau(x) libre(s) demain (${tomorrow}).`);
  }

  // 4) Insert everything in one transaction.
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    async function insertRdv(slot, statut, motif) {
      const [result] = await conn.query(
        'INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [slot.patient_id, slot.medecin_id, slot.debut, slot.fin, motif, statut, createdBy]
      );
      return result.insertId;
    }

    // Finished #1: fully paid (+ ordonnance). Finished #2: unpaid.
    const [paidSlot, unpaidSlot] = plan.finished;
    const paidRdvId = await insertRdv(paidSlot, 'termine', `${MOTIF_PREFIX} · consultation réglée`);
    const [paidConsult] = await conn.query(
      `INSERT INTO consultations
         (rendez_vous_id, patient_id, medecin_id, date_consultation, symptomes, diagnostic, traitement, tension, poids_kg, taille_cm, temperature)
       VALUES (?, ?, ?, ?, 'Contrôle de routine', 'Suivi médical', 'Poursuite du traitement habituel', '12/8', 70.00, 170.00, 36.80)`,
      [paidRdvId, paidSlot.patient_id, paidSlot.medecin_id, paidSlot.fin]
    );
    const paidConsultationId = paidConsult.insertId;
    const tarifPaid = tarifByMedecin.get(paidSlot.medecin_id) ?? 0;
    await conn.query(
      'INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, encaisse_par) VALUES (?, ?, ?, ?, ?, ?)',
      [paidConsultationId, tarifPaid, 'especes', 'paye', paidSlot.fin, createdBy]
    );
    const [ordResult] = await conn.query(
      'INSERT INTO ordonnances (numero, consultation_id, date_ordonnance, remarques) VALUES (?, ?, ?, ?)',
      [`TMP-DEMO-${paidConsultationId}`, paidConsultationId, paidSlot.fin, 'Présenter au prochain contrôle.']
    );
    const ordonnanceId = ordResult.insertId;
    await conn.query('UPDATE ordonnances SET numero = ? WHERE id = ?', [
      `ORD-${paidSlot.fin.slice(0, 4)}-${String(ordonnanceId).padStart(6, '0')}`,
      ordonnanceId,
    ]);
    await conn.query(
      'INSERT INTO ordonnance_lignes (ordonnance_id, medicament, dosage, frequence, duree, instructions) VALUES (?, ?, ?, ?, ?, ?)',
      [ordonnanceId, 'Paracétamol 500mg', '1 comprimé', '2 fois par jour', '3 jours', 'En cas de douleur']
    );

    const unpaidRdvId = await insertRdv(unpaidSlot, 'termine', `${MOTIF_PREFIX} · consultation`);
    await conn.query(
      `INSERT INTO consultations
         (rendez_vous_id, patient_id, medecin_id, date_consultation, symptomes, diagnostic, traitement, tension, poids_kg, taille_cm, temperature)
       VALUES (?, ?, ?, ?, 'Contrôle de routine', 'Suivi médical', 'Poursuite du traitement habituel', '12/8', 68.50, 165.00, 36.60)`,
      [unpaidRdvId, unpaidSlot.patient_id, unpaidSlot.medecin_id, unpaidSlot.fin]
    );

    await insertRdv(plan.inProgress, 'confirme', `${MOTIF_PREFIX} · en cours`);

    const upcomingStatuts = ['confirme', 'confirme', 'en_attente'];
    for (let i = 0; i < plan.upcoming.length; i++) {
      const slot = plan.upcoming[i];
      const statut = upcomingStatuts[i];
      await insertRdv(
        slot,
        statut,
        statut === 'en_attente' ? `${MOTIF_PREFIX} · à confirmer` : `${MOTIF_PREFIX} · consultation à venir`
      );
    }

    const tomorrowStatuts = ['en_attente', 'en_attente', 'en_attente', 'confirme', 'confirme'];
    for (let i = 0; i < tomorrowWithPatients.length; i++) {
      const slot = tomorrowWithPatients[i];
      const statut = tomorrowStatuts[i] ?? 'confirme';
      await insertRdv(
        slot,
        statut,
        statut === 'en_attente' ? `${MOTIF_PREFIX} · demain à confirmer` : `${MOTIF_PREFIX} · demain confirmé`
      );
    }

    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }

  console.log(`Démo accueil prête pour aujourd'hui (${today}, ${jourToday}).`);
  console.log(`Ancre (en cours) : ${plan.anchor}`);
  for (const s of plan.finished) console.log(`  terminé  ${s.debut} → ${s.fin} (patient #${s.patient_id}, médecin #${s.medecin_id})`);
  console.log(`  en cours ${plan.inProgress.debut} → ${plan.inProgress.fin} (patient #${plan.inProgress.patient_id}, médecin #${plan.inProgress.medecin_id})`);
  for (const s of plan.upcoming) console.log(`  à venir  ${s.debut} → ${s.fin} (patient #${s.patient_id}, médecin #${s.medecin_id})`);
  console.log(`  demain (${tomorrow}) : ${tomorrowWithPatients.length} rendez-vous recréés.`);
}

main()
  .catch((error) => {
    console.error('demo:today FAILED:', error.code || '', error.message);
    console.error('Check: MySQL running? Run "npm run db:init" then "npm run seed" first.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
