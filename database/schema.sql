-- Clinique database schema
-- Database : clinique_db (utf8mb4, InnoDB, foreign keys, indexes)
-- Tables   : users, specialites, medecins, horaires_medecin, patients,
--            rendez_vous, consultations, ordonnances, ordonnance_lignes, paiements
-- NOTE: medecins intentionally has NO nom/prenom/email/telephone columns.
--       Identity data lives in users; medecins only carries medical data
--       (numero_ordre, tarif_consultation, bio) linked via user_id.
-- Rebuild  : cd backend && npm run db:init
--            (drops the whole database first - development only)

CREATE DATABASE IF NOT EXISTS clinique_db
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;

USE clinique_db;

-- ---------------------------------------------------------------------------
-- users: authentication accounts
-- role: admin / medecin / secretaire / patient
-- ---------------------------------------------------------------------------
CREATE TABLE users (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nom           VARCHAR(100) NOT NULL,
  prenom        VARCHAR(100) NULL,
  email         VARCHAR(255) NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  role          ENUM('admin', 'medecin', 'secretaire', 'patient') NOT NULL,
  telephone     VARCHAR(30) NULL,
  actif         TINYINT(1) NOT NULL DEFAULT 1,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  last_login_at DATETIME NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_email (email),
  KEY idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- No placeholder account here: real bcrypt accounts are created by
-- backend/scripts/seed.js (npm run seed). A HASH_A_GENERER row must
-- never exist as an unusable login.

-- ---------------------------------------------------------------------------
-- specialites: medical specialties (e.g. Cardiologie, Pediatrie...)
-- ---------------------------------------------------------------------------
CREATE TABLE specialites (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  nom         VARCHAR(100) NOT NULL,
  description TEXT NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_specialites_nom (nom)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- medecins: doctors. Identity (nom, prenom, email, telephone) lives in
-- users and is reached via user_id - deliberately not duplicated here.
-- ---------------------------------------------------------------------------
CREATE TABLE medecins (
  id                 INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id            INT UNSIGNED NOT NULL,
  specialite_id      INT UNSIGNED NULL,
  numero_ordre       VARCHAR(50) NULL,
  tarif_consultation DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  bio                TEXT NULL,
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_medecins_user_id (user_id),
  UNIQUE KEY uq_medecins_numero_ordre (numero_ordre),
  KEY idx_medecins_specialite_id (specialite_id),
  CONSTRAINT fk_medecins_user_id
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_medecins_specialite_id
    FOREIGN KEY (specialite_id) REFERENCES specialites (id)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- horaires_medecin: weekly working hours per doctor + slot duration.
-- Several rows per day are allowed (e.g. 09:00-12:00 and 14:00-17:00),
-- so uniqueness is on the full time range, not just the weekday.
-- ---------------------------------------------------------------------------
CREATE TABLE horaires_medecin (
  id                    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  medecin_id            INT UNSIGNED NOT NULL,
  jour_semaine          ENUM('lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche') NOT NULL,
  heure_debut           TIME NOT NULL,
  heure_fin             TIME NOT NULL,
  duree_creneau_minutes INT NOT NULL DEFAULT 30,
  created_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at            TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_horaires_medecin_creneau (medecin_id, jour_semaine, heure_debut, heure_fin),
  CONSTRAINT chk_horaires_medecin_plage CHECK (heure_fin > heure_debut),
  CONSTRAINT chk_horaires_medecin_duree CHECK (duree_creneau_minutes > 0),
  CONSTRAINT fk_horaires_medecin_medecin_id
    FOREIGN KEY (medecin_id) REFERENCES medecins (id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- patients: optional link to a users account (patient role portal).
-- cin: Moroccan national identity card number, unique when provided.
-- mutuelle: health insurance provider / coverage name.
-- ---------------------------------------------------------------------------
CREATE TABLE patients (
  id             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id        INT UNSIGNED NULL,
  cin            VARCHAR(20) NULL,
  nom            VARCHAR(100) NOT NULL,
  prenom         VARCHAR(100) NULL,
  date_naissance DATE NULL,
  sexe           ENUM('homme', 'femme', 'autre') NULL,
  telephone      VARCHAR(30) NULL,
  adresse        TEXT NULL,
  groupe_sanguin VARCHAR(10) NULL,
  allergies      TEXT NULL,
  antecedents    TEXT NULL,
  mutuelle       VARCHAR(100) NULL,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_patients_user_id (user_id),
  UNIQUE KEY uq_patients_cin (cin),
  KEY idx_patients_nom (nom, prenom),
  CONSTRAINT fk_patients_user_id
    FOREIGN KEY (user_id) REFERENCES users (id)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- rendez_vous: appointments.
-- Double-booking prevention is enforced in application code with an
-- overlap query (date_debut < new_fin AND date_fin > new_debut) for the
-- same medecin with statut NOT IN ('annule'). The indexes below support
-- that check; MySQL/MariaDB has no exclusion constraint for time ranges.
-- created_by: users.id of whoever booked (admin / secretaire / patient...).
-- idx_rendez_vous_date_debut: leading-date index for today's agenda and
-- date-range statistics across all doctors (other indexes lead with
-- medecin_id / patient_id and cannot serve date-only queries).
-- ---------------------------------------------------------------------------
CREATE TABLE rendez_vous (
  id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  patient_id  INT UNSIGNED NOT NULL,
  medecin_id  INT UNSIGNED NOT NULL,
  date_debut  DATETIME NOT NULL,
  date_fin    DATETIME NOT NULL,
  motif       VARCHAR(255) NULL,
  statut      ENUM('en_attente', 'confirme', 'annule', 'termine', 'absent') NOT NULL DEFAULT 'en_attente',
  notes       TEXT NULL,
  created_by  INT UNSIGNED NULL,
  created_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at  TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_rendez_vous_medecin_plage (medecin_id, date_debut, date_fin),
  KEY idx_rendez_vous_patient_date (patient_id, date_debut),
  KEY idx_rendez_vous_medecin_statut_date (medecin_id, statut, date_debut),
  KEY idx_rendez_vous_date_debut (date_debut),
  CONSTRAINT chk_rendez_vous_plage CHECK (date_fin > date_debut),
  CONSTRAINT fk_rendez_vous_patient_id
    FOREIGN KEY (patient_id) REFERENCES patients (id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_rendez_vous_medecin_id
    FOREIGN KEY (medecin_id) REFERENCES medecins (id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_rendez_vous_created_by
    FOREIGN KEY (created_by) REFERENCES users (id)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- consultations: linked to rendez_vous (UNIQUE = at most one per RDV),
-- with clinical measurements. patient_id / medecin_id are denormalized
-- so a consultation can also be recorded without a prior appointment
-- and list queries stay simple.
-- ---------------------------------------------------------------------------
CREATE TABLE consultations (
  id                INT UNSIGNED NOT NULL AUTO_INCREMENT,
  rendez_vous_id    INT UNSIGNED NULL,
  patient_id        INT UNSIGNED NOT NULL,
  medecin_id        INT UNSIGNED NOT NULL,
  date_consultation DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  symptomes         TEXT NULL,
  diagnostic        TEXT NULL,
  traitement        TEXT NULL,
  tension           VARCHAR(20) NULL,
  poids_kg          DECIMAL(5, 2) NULL,
  taille_cm         DECIMAL(5, 2) NULL,
  temperature       DECIMAL(4, 2) NULL,
  notes             TEXT NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_consultations_rendez_vous_id (rendez_vous_id),
  KEY idx_consultations_patient_id (patient_id),
  KEY idx_consultations_medecin_id (medecin_id),
  KEY idx_consultations_date (date_consultation),
  CONSTRAINT fk_consultations_rendez_vous_id
    FOREIGN KEY (rendez_vous_id) REFERENCES rendez_vous (id)
    ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT fk_consultations_patient_id
    FOREIGN KEY (patient_id) REFERENCES patients (id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_consultations_medecin_id
    FOREIGN KEY (medecin_id) REFERENCES medecins (id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- ordonnances: prescription header. numero unique, e.g. ORD-2026-000123.
-- medecin / patient are reached through the consultation.
-- ---------------------------------------------------------------------------
CREATE TABLE ordonnances (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  numero           VARCHAR(20) NOT NULL,
  consultation_id  INT UNSIGNED NOT NULL,
  date_ordonnance  DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  remarques        TEXT NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uq_ordonnances_numero (numero),
  KEY idx_ordonnances_consultation_id (consultation_id),
  KEY idx_ordonnances_date (date_ordonnance),
  CONSTRAINT fk_ordonnances_consultation_id
    FOREIGN KEY (consultation_id) REFERENCES consultations (id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- ordonnance_lignes: prescription lines
-- ---------------------------------------------------------------------------
CREATE TABLE ordonnance_lignes (
  id            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  ordonnance_id INT UNSIGNED NOT NULL,
  medicament    VARCHAR(255) NOT NULL,
  dosage        VARCHAR(100) NULL,
  frequence     VARCHAR(100) NULL,
  duree         VARCHAR(100) NULL,
  instructions  TEXT NULL,
  created_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_ordonnance_lignes_ordonnance_id (ordonnance_id),
  CONSTRAINT fk_ordonnance_lignes_ordonnance_id
    FOREIGN KEY (ordonnance_id) REFERENCES ordonnances (id)
    ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ---------------------------------------------------------------------------
-- paiements: payments linked to a consultation.
-- mode_paiement: especes / carte / cheque / virement / mutuelle
-- statut       : paye / partiel / impaye
-- encaisse_par : users.id of the staff member who collected the payment.
-- ---------------------------------------------------------------------------
CREATE TABLE paiements (
  id               INT UNSIGNED NOT NULL AUTO_INCREMENT,
  consultation_id  INT UNSIGNED NOT NULL,
  montant          DECIMAL(10, 2) NOT NULL,
  mode_paiement    ENUM('especes', 'carte', 'cheque', 'virement', 'mutuelle') NOT NULL DEFAULT 'especes',
  statut           ENUM('paye', 'partiel', 'impaye') NOT NULL DEFAULT 'impaye',
  date_paiement    DATETIME NULL,
  reference        VARCHAR(100) NULL,
  encaisse_par     INT UNSIGNED NULL,
  created_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at       TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_paiements_consultation_id (consultation_id),
  KEY idx_paiements_statut_date (statut, date_paiement),
  CONSTRAINT chk_paiements_montant CHECK (montant >= 0),
  CONSTRAINT fk_paiements_consultation_id
    FOREIGN KEY (consultation_id) REFERENCES consultations (id)
    ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_paiements_encaisse_par
    FOREIGN KEY (encaisse_par) REFERENCES users (id)
    ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
