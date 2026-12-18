# Shifa — Votre santé, simplifiée

**Shifa** est une application web de gestion de clinique : patients, rendez-vous,
consultations, ordonnances (PDF), paiements et statistiques, avec quatre rôles —
**administrateur**, **médecin**, **secrétaire** et **patient**.

- **Backend** : Node.js + Express (modules ES), MySQL/MariaDB (`clinique_db`), JWT + bcrypt, zod, pdfkit + QR code
- **Frontend** : React + Vite + Tailwind CSS v3, React Router, TanStack Query, Recharts, lucide-react, cmdk, sonner
- La base de données s’appelle toujours `clinique_db` ; « Shifa » est la marque utilisée
  dans l’interface, les PDF (`CLINIC_NAME`) et les titres de pages.

## Fonctionnalités par rôle

| Rôle | Fonctionnalités |
|---|---|
| **Administrateur** | Tableau de bord (KPIs, revenus, RDV) ; gestion des médecins (création atomique compte + fiche, horaires, activation/désactivation) ; spécialités (CRUD, suppression bloquée si utilisée) ; utilisateurs (création admin/secrétaire, réinitialisation de mot de passe, activation/désactivation — pas de suppression) ; consultations en lecture ; **Statistiques** complètes (période 30 jours → 12 mois ou personnalisée, export CSV). |
| **Médecin** | Agenda du jour ; consultations depuis un RDV (constantes cliniques, fenêtre de modification de 24 h) ; ordonnances avec PDF et QR code ; statistiques personnelles ; profil et horaires. |
| **Secrétaire** | Patients (création sans compte, dossier, liaison de compte) ; rendez-vous (réservation pour un patient, confirmation, report, annulation) ; **paiements** : liste « à encaisser », encaissement avec reçu imprimable, historique et export CSV. |
| **Patient** | Inscription (compte + fiche en une transaction) ; réservation en 4 étapes avec confirmation `.ics` ; mes rendez-vous (annulation > 2 h avant, report) ; dossier médical ; ordonnances téléchargeables en PDF ; paiements et soldes ; profil et changement de mot de passe. |

Détails d’architecture : [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) ·
Endpoints complets : [`docs/API.md`](docs/API.md)

## Prérequis

- **Node.js 18+** (développement vérifié sous Node 22)
- **XAMPP** avec MariaDB/MySQL — sur cette machine : `C:\xampp_FN` (démarrer MySQL
  dans le panneau de contrôle XAMPP : `C:\xampp_FN\xampp-control.exe`)
- Accès par défaut : `localhost:3306`, utilisateur `root`, sans mot de passe

## Installation pas à pas (Windows + XAMPP)

```powershell
# 0) Démarrer MySQL dans le panneau de contrôle XAMPP (C:\xampp_FN\xampp-control.exe)

# 1) Backend : dépendances + configuration
cd C:\Users\PC\Desktop\projet-youness\Clinique\backend
npm install
Copy-Item .env.example .env     # valeurs par défaut adaptées à XAMPP local

# 2) Base de données + comptes + données de démonstration
npm run db:init     # recrée clinique_db depuis database/schema.sql (SUPPRIME les données existantes)
npm run seed        # comptes réels (mot de passe : Test1234!)
npm run seed:demo   # optionnel : ~6 mois de données réalistes (4 spécialités, 6 médecins, 43 patients, ~255 RDV)

# 3) Backend (terminal 1)
npm start           # http://localhost:3000/api

# 4) Frontend (terminal 2)
cd ..\frontend
npm install         # une seule fois
Copy-Item .env.example .env     # optionnel en dev (défaut : http://localhost:3000/api)
npm run dev         # http://localhost:5173
```

Ouvrez ensuite `http://localhost:5173` et connectez-vous avec un compte ci-dessous.

## Comptes de démonstration (mot de passe : `Test1234!`)

| Rôle | Comptes |
|---|---|
| Administrateur | `admin@clinique.ma` |
| Secrétaire | `secretaire@clinique.ma` |
| Médecins | `dr.alami@clinique.ma`, `dr.benani@clinique.ma` (après `npm run seed`) ; avec `seed:demo` : + `dr.yasmine@`, `dr.karim@`, `dr.salma@`, `dr.omar@clinique.ma` |
| Patients | `patient1@test.ma`, `patient2@test.ma`, `patient3@test.ma` (seed) ; avec `seed:demo` : `patient04@test.ma` … `patient33@test.ma` |

## Variables d’environnement

Backend (`backend/.env`, voir `.env.example` commenté) :

| Variable | Rôle |
|---|---|
| `NODE_ENV` | `development` (défaut) ou `production` — en production, le serveur refuse de démarrer sans `JWT_SECRET` d’au moins 32 caractères |
| `PORT` | Port de l’API (défaut 3000) |
| `CORS_ORIGIN` | Origines frontend autorisées, **séparées par des virgules** |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Connexion MariaDB (`clinique_db`) |
| `JWT_SECRET`, `JWT_EXPIRES_IN` | Signature et durée des jetons |
| `CLINIC_NAME`, `CLINIC_ADDRESS`, `CLINIC_PHONE` | En-tête des ordonnances PDF |
| `MYSQLDUMP_PATH` | (optionnel) chemin de `mysqldump.exe` pour `npm run db:backup` |

Frontend (`frontend/.env`, voir `.env.example` commenté) :

| Variable | Rôle |
|---|---|
| `VITE_API_URL` | URL de base de l’API (défaut : `http://localhost:3000/api`) |

## API

61 endpoints groupés par module : santé, authentification, spécialités,
utilisateurs admin, médecins (+ horaires/créneaux), patients, espace patient
(`/me`), rendez-vous, consultations (+ solde, ordonnance), ordonnances (+ PDF),
paiements (+ à encaisser), statistiques.

**Documentation complète (rôle, corps, exemples) : [`docs/API.md`](docs/API.md)** ·
vérification automatique des middlewares : `npm run audit:routes` (backend).

## Tests

```powershell
cd backend
npm run test:all    # RECREE la base (db:init + seed) AVANT CHAQUE suite, démarre
                    # l'API sur le port de test 3100, exécute les 6 suites,
                    # affiche le tableau récapitulatif et sort en erreur si un échec.
                    # Refusé en production.
```

Suites individuelles (API démarrée sur le port 3000, base propre conseillée) :

```powershell
powershell -ExecutionPolicy Bypass -File scripts\test-auth.ps1
powershell -ExecutionPolicy Bypass -File scripts\test-admin.ps1
powershell -ExecutionPolicy Bypass -File scripts\test-patients.ps1
powershell -ExecutionPolicy Bypass -File scripts\test-rendez-vous.ps1
powershell -ExecutionPolicy Bypass -File scripts\test-consultations.ps1
powershell -ExecutionPolicy Bypass -File scripts\test-paiements-stats.ps1
```

Chaque suite lit `TEST_API_URL` si défini (sinon `http://localhost:3000/api`).
Les assertions de `test-paiements-stats.ps1` calculent leurs valeurs attendues
en SQL direct : elles passent sur base seed seule comme avec les données de démo.

## Production

```powershell
# Backend
cd backend
$env:NODE_ENV = "production"
$env:JWT_SECRET = "<secret aléatoire d'au moins 32 caractères>"
$env:CORS_ORIGIN = "https://votre-domaine"   # liste séparée par virgules si plusieurs origines
npm start                                    # ou un gestionnaire de processus équivalent

# Frontend
cd ..\frontend
npm run build        # génère dist/
npm run preview      # vérification locale du build (port 4173 par défaut)
```

Sauvegarde de la base (dans tous les environnements) :

```powershell
cd backend
npm run db:backup    # mysqldump → backups/clinique_db-AAAAMMJJ-HHmmss.sql (dossier gitignoré)
```

## Dépannage

- **MySQL ne démarre pas / « connect ECONNREFUSED 3306 »** : ouvrir
  `C:\xampp_FN\xampp-control.exe` et cliquer sur **Start** dans la ligne MySQL ;
  vérifier que le port 3306 n’est pas déjà pris (`netstat -ano | findstr :3306`).
- **Port déjà utilisé (3000/3100/5173)** : le frontend est en `strictPort` (il ne
  changera pas de port en silence) ; arrêtez le processus occupant le port ou
  changez `PORT` (backend) / le port Vite, et alignez `CORS_ORIGIN`/`VITE_API_URL`.
- **Erreurs CORS dans le navigateur** : l’origine du frontend doit figurer dans
  `CORS_ORIGIN` (liste séparée par des virgules), ex. `CORS_ORIGIN=http://localhost:5173`.
- **HTTP 429 « Trop de tentatives »** : limiteur de connexion (10/15 min/IP en
  production, 100/15 min en développement) ou limiteur global (300/15 min/IP).
  Patientez 15 minutes ou redémarrez le backend (compteurs en mémoire).
- **« Session expirée »** : le jeton (1 jour par défaut) a expiré ; reconnectez-vous —
  l’application vous ramène à la page précédente après connexion.
- **Base vide / comptes introuvables** : relancer, dans l’ordre,
  `npm run db:init` puis `npm run seed` (puis `npm run seed:demo` si souhaité).
- **Assertions « aujourd’hui » instables près de minuit** : sur cette machine,
  l’heure Windows/MySQL (UTC+0) et le fuseau ICU de Node (`Africa/Casablanca`,
  UTC+1) divergent une heure par jour ; `npm run test:all` épingle donc le fuseau
  du serveur de test sur le décalage Windows (message « Test server TZ pinned »).
  En exécution manuelle des suites isolées contre `npm start`, la même divergence
  peut faire échouer quelques assertions « aujourd’hui » entre 23 h et minuit —
  relancez la suite hors de cette fenêtre.

## Design

Système « clinique calme » : fond chaud `#FAF8F4`, accent teal `#0F766E`, sable
`#C8A15A` ; Fraunces (titres) + Inter (texte) ; tokens CSS clair/foncé
(`frontend/src/index.css`, `frontend/tailwind.config.js`), mode sombre persisté
en local. Détails dans [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md).
