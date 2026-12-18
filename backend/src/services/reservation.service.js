import { pool } from '../config/db.js';
import { toMoney } from './paiement.service.js';
import { getProchainCreneauLibreByMedecin } from './rendezVous.service.js';

// Patient booking endpoints (patient only, route level). Next-slot values
// come from getProchainCreneauLibreByMedecin — the SAME shared slot
// generation as GET /medecins/:id/creneaux (computeFreeSlotsForDate over
// preloaded horaires/appointments), never a second implementation.
// Only active doctors WITH horaires ever appear.

// GET /api/reservation/specialites
export async function listReservationSpecialites() {
  const [specialiteRows] = await pool.query(
    `SELECT s.id, s.nom
     FROM specialites s
     WHERE EXISTS (
       SELECT 1 FROM medecins m
       INNER JOIN users u ON u.id = m.user_id
       INNER JOIN horaires_medecin h ON h.medecin_id = m.id
       WHERE m.specialite_id = s.id AND u.actif = 1
     )
     ORDER BY s.nom ASC`
  );
  if (specialiteRows.length === 0) {
    return { specialites: [] };
  }

  const specialiteIds = specialiteRows.map((r) => r.id);
  const placeholders = specialiteIds.map(() => '?').join(', ');
  const [medecinRows] = await pool.query(
    `SELECT DISTINCT
       m.id, m.specialite_id, mu.nom, mu.prenom, m.tarif_consultation
     FROM medecins m
     INNER JOIN users mu ON mu.id = m.user_id
     INNER JOIN horaires_medecin h ON h.medecin_id = m.id
     WHERE m.specialite_id IN (${placeholders}) AND mu.actif = 1
     ORDER BY mu.nom ASC, mu.prenom ASC, m.id ASC`,
    specialiteIds
  );

  const prochainByMedecin = await getProchainCreneauLibreByMedecin(
    medecinRows.map((r) => r.id),
    14
  );

  const bySpecialite = new Map();
  for (const row of medecinRows) {
    if (!bySpecialite.has(row.specialite_id)) bySpecialite.set(row.specialite_id, []);
    bySpecialite.get(row.specialite_id).push(row);
  }

  const specialites = specialiteRows.map((spec) => {
    const medecins = bySpecialite.get(spec.id) ?? [];
    const tarifs = medecins.map((m) => toMoney(m.tarif_consultation));
    let prochain = null;
    for (const m of medecins) {
      const candidat = prochainByMedecin.get(m.id) ?? null;
      if (candidat && (prochain === null || candidat < prochain)) prochain = candidat;
    }
    return {
      id: spec.id,
      nom: spec.nom,
      nb_medecins: medecins.length,
      medecins: medecins.slice(0, 3).map((m) => ({ id: m.id, nom: m.nom, prenom: m.prenom })),
      tarif_min: tarifs.length ? toMoney(Math.min(...tarifs)) : null,
      tarif_max: tarifs.length ? toMoney(Math.max(...tarifs)) : null,
      prochain_creneau_libre: prochain,
    };
  });

  return { specialites };
}

// GET /api/reservation/medecins?specialite_id=&q=
export async function listReservationMedecins({ specialite_id, q } = {}, patientId) {
  const conditions = ['mu.actif = 1', 'EXISTS (SELECT 1 FROM horaires_medecin h WHERE h.medecin_id = m.id)'];
  const values = [];

  if (specialite_id !== undefined) {
    conditions.push('m.specialite_id = ?');
    values.push(specialite_id);
  }
  if (q) {
    conditions.push(
      "(mu.nom LIKE ? OR mu.prenom LIKE ? OR CONCAT(mu.prenom, ' ', mu.nom) LIKE ? OR CONCAT(mu.nom, ' ', mu.prenom) LIKE ? OR s.nom LIKE ?)"
    );
    const term = `%${q}%`;
    values.push(term, term, term, term, term);
  }

  const where = `WHERE ${conditions.join(' AND ')}`;
  const [rows] = await pool.query(
    `SELECT
       m.id, mu.nom, mu.prenom, m.tarif_consultation, m.bio,
       s.id AS specialite_id, s.nom AS specialite_nom,
       EXISTS (SELECT 1 FROM consultations c WHERE c.patient_id = ? AND c.medecin_id = m.id) AS deja_consulte,
       (SELECT GROUP_CONCAT(DISTINCT h.jour_semaine ORDER BY FIELD(h.jour_semaine, 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche') SEPARATOR ',')
        FROM horaires_medecin h WHERE h.medecin_id = m.id) AS jours_travail
     FROM medecins m
     INNER JOIN users mu ON mu.id = m.user_id
     LEFT JOIN specialites s ON s.id = m.specialite_id
     ${where}
     ORDER BY mu.nom ASC, mu.prenom ASC, m.id ASC`,
    [patientId, ...values]
  );

  const prochainByMedecin = await getProchainCreneauLibreByMedecin(
    rows.map((r) => r.id),
    14
  );

  const medecins = rows.map((row) => ({
    id: row.id,
    nom: row.nom,
    prenom: row.prenom,
    specialite: row.specialite_id ? { id: row.specialite_id, nom: row.specialite_nom } : null,
    tarif_consultation: toMoney(row.tarif_consultation),
    bio: row.bio ?? null,
    jours_travail: row.jours_travail ? String(row.jours_travail).split(',') : [],
    prochain_creneau_libre: prochainByMedecin.get(row.id) ?? null,
    deja_consulte: Boolean(row.deja_consulte),
  }));

  // Already-seen doctors first, then alphabetical (stable from SQL order).
  medecins.sort((a, b) => Number(b.deja_consulte) - Number(a.deja_consulte));

  return { medecins };
}
