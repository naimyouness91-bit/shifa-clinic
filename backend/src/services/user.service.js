import bcrypt from 'bcrypt';
import { pool } from '../config/db.js';
import { ApiError } from '../utils/ApiError.js';
import { getUserProfileById } from './auth.service.js';

const BCRYPT_ROUNDS = 10;
const PUBLIC_COLUMNS = 'id, nom, prenom, email, role, telephone, actif, created_at, updated_at';
const DEDICATED_ENDPOINT_HINT =
  "Pour créer un médecin, utilisez POST /api/medecins. Pour créer un patient, utilisez POST /api/auth/register.";

function isMedecinOuPatient(role) {
  return role === 'medecin' || role === 'patient';
}

export async function getUserByIdOr404(id) {
  const [rows] = await pool.query(
    `SELECT ${PUBLIC_COLUMNS} FROM users WHERE id = ? LIMIT 1`,
    [id]
  );
  if (rows.length === 0) {
    throw new ApiError(404, 'Utilisateur introuvable.');
  }
  return rows[0];
}

// Admin list: pagination + search (nom/prenom/email) + role/actif filters,
// the groupe filter (equipe|patients|tous) and the connexion filter
// (jamais|plus_30j|tous), plus a whitelisted sort.
// password_hash is never selected. Each row also carries last_login_at,
// medecin_id and patient_id (used by the UI to build links).
const USER_LIST_SELECT = `SELECT u.id, u.nom, u.prenom, u.email, u.role, u.telephone, u.actif, u.created_at, u.updated_at, u.last_login_at,
       m.id AS medecin_id, p.id AS patient_id
  FROM users u
  LEFT JOIN medecins m ON m.user_id = u.id
  LEFT JOIN patients p ON p.user_id = u.id`;

// Whitelisted sort keys -> column (table alias u / m / p respected).
const SORT_COLUMNS = {
  nom: 'u.nom',
  role: 'u.role',
  cree_le: 'u.created_at',
  derniere_connexion: 'u.last_login_at',
};

function mapAdminUser(row) {
  return {
    id: row.id,
    nom: row.nom,
    prenom: row.prenom,
    email: row.email,
    role: row.role,
    telephone: row.telephone,
    actif: Boolean(row.actif),
    created_at: row.created_at,
    updated_at: row.updated_at,
    last_login_at: row.last_login_at ?? null,
    medecin_id: row.medecin_id ?? null,
    patient_id: row.patient_id ?? null,
  };
}

// Admin list: pagination + search (nom/prenom/email) + role/actif filters.
// groupe: 'equipe' (admin+secretaire+medecin), 'patients' or 'tous'.
// connexion: 'jamais' (never connected), 'plus_30j' (> 30 days) or 'tous'.
export async function listUsers({ page = 1, limit = 20, search, role, actif, groupe, connexion, sort, ordre }) {
  const conditions = [];
  const values = [];

  // Columns are qualified with u.: the list query joins patients/medecins,
  // whose nom/prenom columns would otherwise make the WHERE ambiguous.
  if (search) {
    conditions.push('(u.nom LIKE ? OR u.prenom LIKE ? OR u.email LIKE ?)');
    const term = `%${search}%`;
    values.push(term, term, term);
  }
  if (role) {
    conditions.push('u.role = ?');
    values.push(role);
  }
  if (actif !== undefined) {
    conditions.push('u.actif = ?');
    values.push(actif ? 1 : 0);
  }
  if (groupe === 'equipe') {
    conditions.push("u.role IN ('admin', 'secretaire', 'medecin')");
  } else if (groupe === 'patients') {
    conditions.push("u.role = 'patient'");
  }
  if (connexion === 'jamais') {
    conditions.push('u.last_login_at IS NULL');
  } else if (connexion === 'plus_30j') {
    conditions.push('u.last_login_at IS NOT NULL AND u.last_login_at <= DATE_SUB(NOW(), INTERVAL 30 DAY)');
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query(`SELECT COUNT(*) AS total FROM users u ${where}`, values);
  const total = countRows[0].total;

  let orderBy = 'u.id';
  if (sort && SORT_COLUMNS[sort]) {
    orderBy = `${SORT_COLUMNS[sort]} ${ordre === 'desc' ? 'DESC' : 'ASC'}`;
  }

  const offset = (page - 1) * limit;
  const [rows] = await pool.query(
    `${USER_LIST_SELECT} ${where} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    [...values, limit, offset]
  );

  return {
    users: rows.map(mapAdminUser),
    total,
    page,
    limit,
    totalPages: Math.max(1, Math.ceil(total / limit)),
  };
}

// Admin detail by id (row click / deep link ?user=ID): same shape as a
// list row, so the UI can reuse the drawer rendering.
export async function getUserByIdOrAdmin(id) {
  const [rows] = await pool.query(`${USER_LIST_SELECT} WHERE u.id = ? LIMIT 1`, [id]);
  if (rows.length === 0) {
    throw new ApiError(404, 'Utilisateur introuvable.');
  }
  return mapAdminUser(rows[0]);
}

// One aggregate query for the compteurs endpoint.
export async function countUsers() {
  const [rows] = await pool.query(`
    SELECT
      COUNT(*) AS total,
      COUNT(CASE WHEN u.role = 'admin' THEN 1 END) AS admins,
      COUNT(CASE WHEN u.role = 'secretaire' THEN 1 END) AS secretaires,
      COUNT(CASE WHEN u.role = 'medecin' THEN 1 END) AS medecins,
      COUNT(CASE WHEN u.role = 'patient' THEN 1 END) AS patients,
      COUNT(CASE WHEN u.actif = 0 THEN 1 END) AS inactifs,
      COUNT(CASE WHEN u.role IN ('admin', 'secretaire', 'medecin') THEN 1 END) AS equipe,
      COUNT(CASE WHEN u.last_login_at IS NULL AND u.role IN ('admin', 'secretaire', 'medecin') THEN 1 END) AS equipe_jamais_connectes
    FROM users u
  `);
  return rows[0];
}

export async function createUser(data) {
  if (isMedecinOuPatient(data.role)) {
    throw new ApiError(400, `Le rôle '${data.role}' ne peut pas être créé ici. ${DEDICATED_ENDPOINT_HINT}`);
  }

  const [emailRows] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [data.email]);
  if (emailRows.length > 0) {
    throw new ApiError(409, 'Un compte avec cet email existe déjà.');
  }

  const passwordHash = await bcrypt.hash(data.password, BCRYPT_ROUNDS);

  try {
    const [result] = await pool.query(
      'INSERT INTO users (nom, prenom, email, password_hash, role, telephone, actif) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [
        data.nom,
        data.prenom,
        data.email,
        passwordHash,
        data.role,
        data.telephone ?? null,
        data.actif === undefined ? 1 : data.actif ? 1 : 0,
      ]
    );
    return getUserProfileById(result.insertId);
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      throw new ApiError(409, 'Un compte avec cet email existe déjà.');
    }
    throw error;
  }
}

export async function updateUser(id, data) {
  const current = await getUserByIdOr404(id);

  // Role changes to/from medecin/patient are forbidden here: those
  // accounts are managed via their dedicated endpoints.
  if (
    data.role !== undefined &&
    data.role !== current.role &&
    (isMedecinOuPatient(current.role) || isMedecinOuPatient(data.role))
  ) {
    throw new ApiError(
      400,
      "Impossible de modifier le rôle vers ou depuis 'medecin'/'patient' ici. Utilisez les endpoints dédiés (POST /api/medecins, POST /api/auth/register)."
    );
  }

  const sets = [];
  const values = [];
  if (data.nom !== undefined) { sets.push('nom = ?'); values.push(data.nom); }
  if (data.prenom !== undefined) { sets.push('prenom = ?'); values.push(data.prenom); }
  if (data.telephone !== undefined) { sets.push('telephone = ?'); values.push(data.telephone); }
  if (data.role !== undefined) { sets.push('role = ?'); values.push(data.role); }
  if (data.actif !== undefined) { sets.push('actif = ?'); values.push(data.actif ? 1 : 0); }

  await pool.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, [...values, id]);
  return getUserProfileById(id);
}

export async function resetUserPassword(id, password) {
  await getUserByIdOr404(id);
  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [passwordHash, id]);
  return getUserProfileById(id);
}

// Soft toggle only: users are never hard-deleted.
export async function setUserActif(id, actif, currentUserId) {
  await getUserByIdOr404(id);

  if (!actif && id === currentUserId) {
    throw new ApiError(400, 'Vous ne pouvez pas désactiver votre propre compte administrateur.');
  }

  await pool.query('UPDATE users SET actif = ? WHERE id = ?', [actif ? 1 : 0, id]);
  return getUserProfileById(id);
}
