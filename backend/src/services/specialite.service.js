import { pool } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';

// Admin-only enrichment for GET /specialites?include=details. Bulk
// parameterized queries (no N+1) for all returned specialties.
async function attachDetails(specialites) {
  if (specialites.length === 0) return specialites;
  const ids = specialites.map((s) => s.id);
  const placeholders = ids.map(() => '?').join(', ');

  const [doctorRows] = await pool.query(
    `SELECT m.id, m.specialite_id, u.nom, u.prenom, u.actif
     FROM medecins m
     INNER JOIN users u ON u.id = m.user_id
     WHERE m.specialite_id IN (${placeholders})
     ORDER BY m.specialite_id ASC, u.actif DESC, u.nom ASC, u.prenom ASC, m.id ASC`,
    ids
  );

  const [statRows] = await pool.query(
    `SELECT
       s.id AS specialite_id,
       COUNT(DISTINCT CASE WHEN u.actif = 1 THEN m.id END) AS nb_medecins_actifs,
       MIN(CASE WHEN u.actif = 1 THEN m.tarif_consultation END) AS tarif_min,
       MAX(CASE WHEN u.actif = 1 THEN m.tarif_consultation END) AS tarif_max,
       COUNT(DISTINCT CASE
         WHEN c.date_consultation >= DATE_SUB(NOW(), INTERVAL 30 DAY) THEN c.id
       END) AS consultations_30j
     FROM specialites s
     LEFT JOIN medecins m ON m.specialite_id = s.id
     LEFT JOIN users u ON u.id = m.user_id
     LEFT JOIN consultations c ON c.medecin_id = m.id
     WHERE s.id IN (${placeholders})
     GROUP BY s.id`,
    ids
  );

  const medecinsBySpecialite = new Map();
  for (const row of doctorRows) {
    if (!medecinsBySpecialite.has(row.specialite_id)) {
      medecinsBySpecialite.set(row.specialite_id, []);
    }
    medecinsBySpecialite.get(row.specialite_id).push({
      id: row.id,
      nom: row.nom,
      prenom: row.prenom,
      actif: Boolean(row.actif),
    });
  }
  const statsBySpecialite = new Map(statRows.map((row) => [row.specialite_id, row]));

  return specialites.map((specialite) => {
    const stats = statsBySpecialite.get(specialite.id);
    return {
      ...specialite,
      medecins: medecinsBySpecialite.get(specialite.id) ?? [],
      nb_medecins_actifs: Number(stats?.nb_medecins_actifs ?? 0),
      consultations_30j: Number(stats?.consultations_30j ?? 0),
      tarif_min: stats?.tarif_min === null || stats?.tarif_min === undefined ? null : Number(stats.tarif_min),
      tarif_max: stats?.tarif_max === null || stats?.tarif_max === undefined ? null : Number(stats.tarif_max),
    };
  });
}

export async function listSpecialites({ include } = {}, viewerRole) {
  const [rows] = await pool.query(
    'SELECT id, nom, description, created_at, updated_at FROM specialites ORDER BY nom ASC'
  );
  // Details are admin-only; other roles keep their exact payload.
  if (include === 'details' && viewerRole === 'admin') {
    return attachDetails(rows);
  }
  return rows;
}

export async function getSpecialiteById(id) {
  const [rows] = await pool.query(
    'SELECT id, nom, description, created_at, updated_at FROM specialites WHERE id = ? LIMIT 1',
    [id]
  );
  if (rows.length === 0) {
    throw new ApiError(404, 'Spécialité introuvable.');
  }
  return rows[0];
}

async function assertNomDisponible(nom, excludeId = null) {
  const [rows] = excludeId
    ? await pool.query('SELECT id FROM specialites WHERE nom = ? AND id <> ? LIMIT 1', [nom, excludeId])
    : await pool.query('SELECT id FROM specialites WHERE nom = ? LIMIT 1', [nom]);
  if (rows.length > 0) {
    throw new ApiError(409, 'Une spécialité avec ce nom existe déjà.');
  }
}

export async function createSpecialite(data) {
  await assertNomDisponible(data.nom);
  try {
    const [result] = await pool.query(
      'INSERT INTO specialites (nom, description) VALUES (?, ?)',
      [data.nom, data.description ?? null]
    );
    return getSpecialiteById(result.insertId);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(409, 'Une spécialité avec ce nom existe déjà.');
    }
    throw error;
  }
}

export async function updateSpecialite(id, data) {
  await getSpecialiteById(id);
  if (data.nom !== undefined) {
    await assertNomDisponible(data.nom, id);
  }

  const sets = [];
  const values = [];
  if (data.nom !== undefined) { sets.push('nom = ?'); values.push(data.nom); }
  if (data.description !== undefined) { sets.push('description = ?'); values.push(data.description); }

  try {
    await pool.query(`UPDATE specialites SET ${sets.join(', ')} WHERE id = ?`, [...values, id]);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(409, 'Une spécialité avec ce nom existe déjà.');
    }
    throw error;
  }
  return getSpecialiteById(id);
}

export async function deleteSpecialite(id) {
  await getSpecialiteById(id);

  const [usage] = await pool.query(
    'SELECT COUNT(*) AS total FROM medecins WHERE specialite_id = ?',
    [id]
  );
  if (usage[0].total > 0) {
    throw new ApiError(
      409,
      'Impossible de supprimer cette spécialité : elle est utilisée par un ou plusieurs médecins.'
    );
  }

  await pool.query('DELETE FROM specialites WHERE id = ?', [id]);
  return { id };
}
