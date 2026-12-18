import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';

const BCRYPT_ROUNDS = 10;
const GENERIC_LOGIN_ERROR = 'Email ou mot de passe incorrect.';
// Columns exposed to API-safe user objects (never password_hash).
const PUBLIC_USER_COLUMNS =
  'id, nom, prenom, email, role, telephone, actif, created_at, updated_at';
// Same + last_login_at: only /auth/me (and admin endpoints) may expose it.
const ME_USER_COLUMNS =
  'id, nom, prenom, email, role, telephone, actif, created_at, updated_at, last_login_at';

// Build the API-safe user object. password_hash is NEVER copied here:
// fields are picked explicitly instead of spreading the DB row.
// last_login_at is only copied when the row actually carries it
// (login/authenticate rows never select it).
function toPublicUser(row) {
  if (!row) return null;
  const user = {
    id: row.id,
    nom: row.nom,
    prenom: row.prenom,
    email: row.email,
    role: row.role,
    telephone: row.telephone,
    actif: Boolean(row.actif),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
  if ('last_login_at' in row) {
    user.last_login_at = row.last_login_at;
  }
  return user;
}

async function findLinkedIds(userId, executor = pool) {
  const [patients] = await executor.query(
    'SELECT id FROM patients WHERE user_id = ? LIMIT 1',
    [userId]
  );
  const [medecins] = await executor.query(
    'SELECT id FROM medecins WHERE user_id = ? LIMIT 1',
    [userId]
  );
  return {
    patient_id: patients[0]?.id ?? null,
    medecin_id: medecins[0]?.id ?? null,
  };
}

export async function findUserById(userId, executor = pool, columns = PUBLIC_USER_COLUMNS) {
  const [rows] = await executor.query(
    `SELECT ${columns} FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  return rows[0] ?? null;
}

async function buildUserProfile(userId, columns) {
  const row = await findUserById(userId, pool, columns);
  if (!row) return null;
  const linked = await findLinkedIds(userId);
  return { ...toPublicUser(row), ...linked };
}

// Full profile for /me and authenticate(): public user + linked ids.
// getUserProfileById (login / register / admin mutations) deliberately
// does NOT select last_login_at: it must never leak there.
export async function getUserProfileById(userId) {
  return buildUserProfile(userId, PUBLIC_USER_COLUMNS);
}

// The "own" profile: same as getUserProfileById but also exposes
// last_login_at (used by GET /auth/me only).
export async function getMyProfileById(userId) {
  return buildUserProfile(userId, ME_USER_COLUMNS);
}

// Internal only (login): this row DOES contain password_hash and must
// never be sent to a client. Callers must go through toPublicUser().
async function findUserByEmailWithHash(email) {
  const [rows] = await pool.query(
    `SELECT ${PUBLIC_USER_COLUMNS}, password_hash FROM users WHERE email = ? LIMIT 1`,
    [email]
  );
  return rows[0] ?? null;
}

function signToken(user) {
  // Payload required by the spec: id + role. Valid 1 day.
  return jwt.sign({ id: user.id, role: user.role }, env.jwtSecret, {
    expiresIn: '1d',
  });
}

// POST /register - patients only, in a single transaction:
// users row (role forced to "patient") + linked patients row.
export async function registerPatient(data) {
  const { nom, prenom, email, password, telephone, cin, date_naissance, sexe } = data;

  const [emailRows] = await pool.query('SELECT id FROM users WHERE email = ? LIMIT 1', [email]);
  if (emailRows.length > 0) {
    throw new ApiError(409, 'Un compte avec cet email existe déjà.');
  }

  if (cin) {
    const [cinRows] = await pool.query('SELECT id FROM patients WHERE cin = ? LIMIT 1', [cin]);
    if (cinRows.length > 0) {
      throw new ApiError(409, 'Un patient avec ce CIN existe déjà.');
    }
  }

  const passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);

  const connection = await pool.getConnection();
  let userId;
  try {
    await connection.beginTransaction();

    const [userResult] = await connection.query(
      'INSERT INTO users (nom, prenom, email, password_hash, role, telephone) VALUES (?, ?, ?, ?, ?, ?)',
      [nom, prenom, email, passwordHash, 'patient', telephone]
    );
    userId = userResult.insertId;

    await connection.query(
      'INSERT INTO patients (user_id, cin, nom, prenom, date_naissance, sexe, telephone) VALUES (?, ?, ?, ?, ?, ?, ?)',
      [userId, cin ?? null, nom, prenom, date_naissance ?? null, sexe ?? null, telephone]
    );

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (error.code === 'ER_DUP_ENTRY') {
      // Lost a race against the unique indexes above.
      throw new ApiError(409, 'Un compte avec cet email ou ce CIN existe déjà.');
    }
    throw error;
  } finally {
    connection.release();
  }

  const user = await getUserProfileById(userId);
  return { user, patient_id: user.patient_id };
}

// POST /login - generic error for wrong email AND wrong password,
// inactive accounts refused only after credentials check out.
export async function loginUser({ email, password }) {
  const row = await findUserByEmailWithHash(email);

  if (!row) {
    throw new ApiError(401, GENERIC_LOGIN_ERROR);
  }

  const passwordOk = await bcrypt.compare(password, row.password_hash);
  if (!passwordOk) {
    throw new ApiError(401, GENERIC_LOGIN_ERROR);
  }

  if (!row.actif) {
    throw new ApiError(403, 'Compte désactivé. Veuillez contacter la clinique.');
  }

  // Successful login only: record the current time (parameterized).
  // Failed attempts (unknown email / wrong password) never touch it.
  await pool.query('UPDATE users SET last_login_at = ? WHERE id = ?', [new Date(), row.id]);

  const linked = await findLinkedIds(row.id);
  const user = { ...toPublicUser(row), ...linked };

  return { token: signToken(user), user };
}

// PATCH /auth/password (authenticated): verify current password, then hash the new one.
export async function changePassword(userId, { currentPassword, newPassword }) {
  const [rows] = await pool.query(
    `SELECT ${PUBLIC_USER_COLUMNS}, password_hash FROM users WHERE id = ? LIMIT 1`,
    [userId]
  );
  const row = rows[0] ?? null;
  if (!row) {
    throw new ApiError(404, 'Utilisateur introuvable.');
  }

  const currentOk = await bcrypt.compare(currentPassword, row.password_hash);
  if (!currentOk) {
    throw new ApiError(401, 'Mot de passe actuel incorrect.');
  }

  const sameAsCurrent = await bcrypt.compare(newPassword, row.password_hash);
  if (sameAsCurrent) {
    throw new ApiError(400, 'Le nouveau mot de passe doit être différent du mot de passe actuel.');
  }

  const newHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await pool.query('UPDATE users SET password_hash = ? WHERE id = ?', [newHash, userId]);

  return getUserProfileById(userId);
}

export { toPublicUser, signToken };
