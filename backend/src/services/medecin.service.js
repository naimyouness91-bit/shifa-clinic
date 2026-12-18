import bcrypt from 'bcrypt';
import { pool } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { listHoraires } from './horaire.service.js';
import { getProchainCreneauLibreByMedecin } from './rendezVous.service.js';

const BCRYPT_ROUNDS = 10;
const JOURS_ORDER =
  "FIELD(h.jour_semaine, 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche')";

// ISO weekday numbers stored in horaires_medecin.jour_semaine.
const JOURS_NUMERO = {
  lundi: 1,
  mardi: 2,
  mercredi: 3,
  jeudi: 4,
  vendredi: 5,
  samedi: 6,
  dimanche: 7,
};

// Whitelisted server-side sort keys (schema arrays only). Direction is
// validated by zod (asc | desc).
function resolveOrderBy(sort, ordre) {
  const dir = ordre === 'desc' ? 'DESC' : 'ASC';
  switch (sort) {
    case 'specialite':
      return `ORDER BY (s.nom IS NULL) ASC, s.nom ${dir}, u.nom ASC, u.prenom ASC`;
    case 'tarif':
      return `ORDER BY m.tarif_consultation ${dir}, u.nom ASC, u.prenom ASC`;
    case 'activite':
      return `ORDER BY (
        SELECT COUNT(*) FROM consultations c30
        WHERE c30.medecin_id = m.id
          AND c30.date_consultation >= DATE_SUB(NOW(), INTERVAL 30 DAY)
      ) ${dir}, u.nom ASC, u.prenom ASC`;
    case 'nom':
    default:
      return `ORDER BY u.nom ${dir}, u.prenom ASC`;
  }
}

// Admin-only enrichment for GET /medecins?include=activite. Runs bulk
// parameterized queries for the returned page rows only (limit <= 100).
async function attachActivite(medecins) {
  if (medecins.length === 0) return medecins;
  const ids = medecins.map((m) => m.id);
  const placeholders = ids.map(() => '?').join(', ');

  const [horaireRows] = await pool.query(
    `SELECT DISTINCT medecin_id, jour_semaine
     FROM horaires_medecin
     WHERE medecin_id IN (${placeholders})`,
    ids
  );
  const [consultationRows] = await pool.query(
    `SELECT medecin_id, COUNT(*) AS total
     FROM consultations
     WHERE medecin_id IN (${placeholders})
       AND date_consultation >= DATE_SUB(NOW(), INTERVAL 30 DAY)
     GROUP BY medecin_id`,
    ids
  );
  const prochainByMedecin = await getProchainCreneauLibreByMedecin(ids, 14);

  const joursByMedecin = new Map();
  for (const row of horaireRows) {
    const numero = JOURS_NUMERO[row.jour_semaine];
    if (!numero) continue;
    if (!joursByMedecin.has(row.medecin_id)) joursByMedecin.set(row.medecin_id, new Set());
    joursByMedecin.get(row.medecin_id).add(numero);
  }
  const consultationsByMedecin = new Map(
    consultationRows.map((row) => [row.medecin_id, Number(row.total || 0)])
  );

  return medecins.map((medecin) => ({
    ...medecin,
    jours_travail: [...(joursByMedecin.get(medecin.id) ?? [])].sort((a, b) => a - b),
    prochain_creneau_libre: prochainByMedecin.get(medecin.id) ?? null,
    consultations_30j: consultationsByMedecin.get(medecin.id) ?? 0,
  }));
}

// Columns use the exact schema.sql names. Identity comes from users (u),
// specialty name from specialites (s); medecins (m) holds only medical data.
const MEDECIN_SELECT = `
  SELECT
    m.id,
    m.user_id,
    u.nom,
    u.prenom,
    u.email,
    u.telephone,
    u.actif,
    s.id AS specialite_id,
    s.nom AS specialite,
    m.numero_ordre,
    m.tarif_consultation,
    m.bio,
    m.created_at,
    m.updated_at
  FROM medecins m
  INNER JOIN users u ON u.id = m.user_id
  LEFT JOIN specialites s ON s.id = m.specialite_id
`;

// Privacy rule: email is exposed only to admin / secretaire.
// Inactive filtering is done in SQL (see list/details below).
function mapMedecin(row, viewerRole) {
  if (!row) return null;
  const medecin = {
    id: row.id,
    user_id: row.user_id,
    nom: row.nom,
    prenom: row.prenom,
    specialite_id: row.specialite_id,
    specialite: row.specialite,
    numero_ordre: row.numero_ordre,
    tarif_consultation: Number(row.tarif_consultation),
    bio: row.bio,
    telephone: row.telephone,
    actif: Boolean(row.actif),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if (viewerRole === 'admin' || viewerRole === 'secretaire') {
    medecin.email = row.email;
  }
  return medecin;
}

export async function listMedecins(
  { search, specialite_id, page, limit, actif, sort, ordre, include } = {},
  viewerRole
) {
  const conditions = [];
  const values = [];
  // Activity fields are admin-only; other roles keep their exact payload.
  const withActivite = include === 'activite' && viewerRole === 'admin';

  // Only active doctors are visible to non-admin roles.
  if (viewerRole !== 'admin') {
    conditions.push('u.actif = 1');
  } else if (actif !== undefined) {
    conditions.push('u.actif = ?');
    values.push(actif ? 1 : 0);
  }
  if (search) {
    conditions.push('(u.nom LIKE ? OR u.prenom LIKE ? OR CONCAT(u.prenom, \' \', u.nom) LIKE ? OR CONCAT(u.nom, \' \', u.prenom) LIKE ?)');
    const term = `%${search}%`;
    values.push(term, term, term, term);
  }
  if (specialite_id !== undefined) {
    conditions.push('m.specialite_id = ?');
    values.push(specialite_id);
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderBy = resolveOrderBy(sort, ordre);

  // Optional server-side pagination (only when limit is provided).
  if (limit !== undefined) {
    const currentPage = page ?? 1;
    const [countRows] = await pool.query(
      `SELECT COUNT(*) AS total FROM medecins m INNER JOIN users u ON u.id = m.user_id ${where}`,
      values
    );
    const total = countRows[0].total;
    const [rows] = await pool.query(
      `${MEDECIN_SELECT} ${where} ${orderBy} LIMIT ? OFFSET ?`,
      [...values, limit, (currentPage - 1) * limit]
    );
    let medecins = rows.map((row) => mapMedecin(row, viewerRole));
    if (withActivite) medecins = await attachActivite(medecins);
    return {
      medecins,
      total,
      page: currentPage,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  const [rows] = await pool.query(
    `${MEDECIN_SELECT} ${where} ${orderBy}`,
    values
  );
  let medecins = rows.map((row) => mapMedecin(row, viewerRole));
  if (withActivite) medecins = await attachActivite(medecins);
  return medecins;
}

export async function getMedecinDetail(medecinId, viewerRole) {
  const [rows] = await pool.query(`${MEDECIN_SELECT} WHERE m.id = ? LIMIT 1`, [medecinId]);
  if (rows.length === 0) {
    throw new ApiError(404, 'Médecin introuvable.');
  }
  // Non-admin roles only see active doctors (consistent with the list).
  if (viewerRole !== 'admin' && !rows[0].actif) {
    throw new ApiError(404, 'Médecin introuvable.');
  }

  const medecin = mapMedecin(rows[0], viewerRole);
  const horaires = await listHoraires(medecinId);
  return { ...medecin, horaires };
}

function mapDupEntry(error) {
  const message = String(error.message || '');
  if (message.includes('numero_ordre')) {
    return new ApiError(409, "Un médecin avec ce numéro d'ordre existe déjà.");
  }
  if (message.includes('email')) {
    return new ApiError(409, 'Un compte avec cet email existe déjà.');
  }
  return new ApiError(409, 'Un compte avec cet email ou ce numéro d\'ordre existe déjà.');
}

async function assertEmailDisponible(email, excludeUserId = null) {
  const [rows] = excludeUserId
    ? await pool.query('SELECT id FROM users WHERE email = ? AND id <> ? LIMIT 1', [email, excludeUserId])
    : await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
  if (rows.length > 0) {
    throw new ApiError(409, 'Un compte avec cet email existe déjà.');
  }
}

async function assertNumeroOrdreDisponible(numeroOrdre, excludeMedecinId = null) {
  if (!numeroOrdre) return;
  const [rows] = excludeMedecinId
    ? await pool.query('SELECT id FROM medecins WHERE numero_ordre = ? AND id <> ? LIMIT 1', [numeroOrdre, excludeMedecinId])
    : await pool.query('SELECT id FROM medecins WHERE numero_ordre = ? LIMIT 1', [numeroOrdre]);
  if (rows.length > 0) {
    throw new ApiError(409, "Un médecin avec ce numéro d'ordre existe déjà.");
  }
}

async function assertSpecialiteExiste(specialiteId) {
  const [rows] = await pool.query('SELECT id FROM specialites WHERE id = ? LIMIT 1', [specialiteId]);
  if (rows.length === 0) {
    throw new ApiError(400, 'Spécialité introuvable.');
  }
}

// POST (admin): users row + medecins row in ONE transaction.
// If the medecins insert fails, the transaction rolls back and no
// orphan user is left behind.
export async function createMedecin(data) {
  await assertEmailDisponible(data.email);
  await assertNumeroOrdreDisponible(data.numero_ordre);
  await assertSpecialiteExiste(data.specialite_id);

  const passwordHash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);

  const connection = await pool.getConnection();
  let medecinId;
  try {
    await connection.beginTransaction();

    const [userResult] = await connection.query(
      'INSERT INTO users (nom, prenom, email, password_hash, role, telephone) VALUES (?, ?, ?, ?, ?, ?)',
      [data.nom, data.prenom, data.email, passwordHash, 'medecin', data.telephone ?? null]
    );
    const userId = userResult.insertId;

    const [medecinResult] = await connection.query(
      'INSERT INTO medecins (user_id, specialite_id, numero_ordre, tarif_consultation, bio) VALUES (?, ?, ?, ?, ?)',
      [userId, data.specialite_id, data.numero_ordre, data.tarif_consultation, data.bio ?? null]
    );
    medecinId = medecinResult.insertId;

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw mapDupEntry(error);
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      throw new ApiError(400, 'Spécialité introuvable.');
    }
    throw error;
  } finally {
    connection.release();
  }

  return getMedecinDetail(medecinId, 'admin');
}

// PUT (admin): updates users + medecins in one transaction.
export async function updateMedecin(medecinId, data) {
  const [rows] = await pool.query('SELECT id, user_id FROM medecins WHERE id = ? LIMIT 1', [medecinId]);
  if (rows.length === 0) {
    throw new ApiError(404, 'Médecin introuvable.');
  }
  const userId = rows[0].user_id;

  if (data.email !== undefined) await assertEmailDisponible(data.email, userId);
  if (data.numero_ordre !== undefined) await assertNumeroOrdreDisponible(data.numero_ordre, medecinId);
  if (data.specialite_id !== undefined) await assertSpecialiteExiste(data.specialite_id);

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    const userSets = [];
    const userValues = [];
    if (data.nom !== undefined) { userSets.push('nom = ?'); userValues.push(data.nom); }
    if (data.prenom !== undefined) { userSets.push('prenom = ?'); userValues.push(data.prenom); }
    if (data.email !== undefined) { userSets.push('email = ?'); userValues.push(data.email); }
    if (data.telephone !== undefined) { userSets.push('telephone = ?'); userValues.push(data.telephone); }
    if (userSets.length > 0) {
      await connection.query(`UPDATE users SET ${userSets.join(', ')} WHERE id = ?`, [...userValues, userId]);
    }

    const medecinSets = [];
    const medecinValues = [];
    if (data.specialite_id !== undefined) { medecinSets.push('specialite_id = ?'); medecinValues.push(data.specialite_id); }
    if (data.numero_ordre !== undefined) { medecinSets.push('numero_ordre = ?'); medecinValues.push(data.numero_ordre); }
    if (data.tarif_consultation !== undefined) { medecinSets.push('tarif_consultation = ?'); medecinValues.push(data.tarif_consultation); }
    if (data.bio !== undefined) { medecinSets.push('bio = ?'); medecinValues.push(data.bio); }
    if (medecinSets.length > 0) {
      await connection.query(
        `UPDATE medecins SET ${medecinSets.join(', ')} WHERE id = ?`,
        [...medecinValues, medecinId]
      );
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') throw mapDupEntry(error);
    if (error.code === 'ER_NO_REFERENCED_ROW_2') {
      throw new ApiError(400, 'Spécialité introuvable.');
    }
    throw error;
  } finally {
    connection.release();
  }

  return getMedecinDetail(medecinId, 'admin');
}

// PATCH actif (admin): toggles the linked users row.
export async function setMedecinActif(medecinId, actif) {
  const [rows] = await pool.query('SELECT user_id FROM medecins WHERE id = ? LIMIT 1', [medecinId]);
  if (rows.length === 0) {
    throw new ApiError(404, 'Médecin introuvable.');
  }
  await pool.query('UPDATE users SET actif = ? WHERE id = ?', [actif ? 1 : 0, rows[0].user_id]);
  return getMedecinDetail(medecinId, 'admin');
}

// PUT /me/profile (medecin self-service): bio + telephone only.
export async function updateOwnProfile(medecinId, data) {
  const [rows] = await pool.query('SELECT user_id FROM medecins WHERE id = ? LIMIT 1', [medecinId]);
  if (rows.length === 0) {
    throw new ApiError(404, 'Profil médecin introuvable.');
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    if (data.telephone !== undefined) {
      await connection.query('UPDATE users SET telephone = ? WHERE id = ?', [data.telephone, rows[0].user_id]);
    }
    if (data.bio !== undefined) {
      await connection.query('UPDATE medecins SET bio = ? WHERE id = ?', [data.bio, medecinId]);
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  // The medecin views their own profile (email stays admin/secretaire-only here).
  return getMedecinDetail(medecinId, 'medecin');
}

export { JOURS_ORDER };
