import { pool } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';

const JOURS_ORDER =
  "FIELD(jour_semaine, 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche')";

export async function getMedecinRowOr404(medecinId, executor = pool) {
  const [rows] = await executor.query(
    'SELECT id, user_id FROM medecins WHERE id = ? LIMIT 1',
    [medecinId]
  );
  if (rows.length === 0) {
    throw new ApiError(404, 'Médecin introuvable.');
  }
  return rows[0];
}

export async function listHoraires(medecinId) {
  await getMedecinRowOr404(medecinId);
  const [rows] = await pool.query(
    `SELECT id, medecin_id, jour_semaine, heure_debut, heure_fin, duree_creneau_minutes
     FROM horaires_medecin
     WHERE medecin_id = ?
     ORDER BY ${JOURS_ORDER}, heure_debut ASC`,
    [medecinId]
  );
  return rows;
}

// Defense in depth: the zod validator already checks this, but the
// service re-validates in case it is ever called from elsewhere.
function assertValidHoraires(horaires) {
  for (const entry of horaires) {
    if (entry.duree_creneau_minutes < 10 || entry.duree_creneau_minutes > 120) {
      throw new ApiError(400, 'La durée du créneau doit être entre 10 et 120 minutes.');
    }
    if (entry.heure_fin <= entry.heure_debut) {
      throw new ApiError(
        400,
        `Heure de fin invalide le ${entry.jour_semaine} : elle doit être après l'heure de début.`
      );
    }
  }

  const byDay = new Map();
  for (const entry of horaires) {
    const list = byDay.get(entry.jour_semaine) ?? [];
    list.push(entry);
    byDay.set(entry.jour_semaine, list);
  }
  for (const [jour, list] of byDay) {
    const sorted = [...list].sort((a, b) => a.heure_debut.localeCompare(b.heure_debut));
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].heure_debut < sorted[i - 1].heure_fin) {
        throw new ApiError(400, `Les horaires se chevauchent le ${jour}.`);
      }
    }
  }
}

// Replaces the whole weekly schedule atomically (delete + inserts).
export async function replaceHoraires(medecinId, horaires) {
  assertValidHoraires(horaires);
  await getMedecinRowOr404(medecinId);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.query('DELETE FROM horaires_medecin WHERE medecin_id = ?', [medecinId]);

    for (const entry of horaires) {
      await connection.query(
        `INSERT INTO horaires_medecin (medecin_id, jour_semaine, heure_debut, heure_fin, duree_creneau_minutes)
         VALUES (?, ?, ?, ?, ?)`,
        [
          medecinId,
          entry.jour_semaine,
          entry.heure_debut,
          entry.heure_fin,
          entry.duree_creneau_minutes,
        ]
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(400, 'Créneau en double dans les horaires.');
    }
    throw error;
  } finally {
    connection.release();
  }

  return listHoraires(medecinId);
}
