# Shifa — Architecture

## Vue d’ensemble

```
┌──────────────────────────── Navigateur (React + Vite, port 5173) ────────────────────────────┐
│  App.jsx (routes par rôle, titres par route, code-splitting React.lazy)                      │
│  AuthContext (JWT localStorage, 401 global → /login avec retour) · ThemeContext (clair par   │
│  défaut, mode sombre persisté) · TanStack Query (cache/requêtes)                              │
│       │                                                                                       │
│       │  fetch/axios  Authorization: Bearer <JWT>   VITE_API_URL=http://localhost:3000/api   │
└───────┼───────────────────────────────────────────────────────────────────────────────────────┘
        ▼
┌──────────────────────────── Backend Express (ES modules, port 3000) ─────────────────────────┐
│  app.js : helmet → compression → CORS (liste) → requestLogger → json(100kb) → apiLimiter     │
│       │                                                                                       │
│   ┌───┴───────────── Routes (routes/*.routes.js) ───────────────────────────────┐           │
│   │  authenticate (JWT vérifié + utilisateur rechargé en DB)                      │           │
│   │  authorize(rôles) + validate(zod) + contrôles d’appartenance (ownership)     │           │
│   └───────────────┬───────────────────────────────────────────────────────────────┘           │
│                   ▼                                                                            │
│   Services (services/*.service.js) : règles métier, transactions mysql2                      │
│                   ▼                                                                            │
│   pool mysql2/promise ──► MariaDB clinique_db (utf8mb4, InnoDB, FK)                          │
│                   │                                                                            │
│   pdf.service.js : ordonnance PDF (pdfkit + QR code)                                           │
└──────────────────────────────────────────────────────────────────────────────────────────────┘
```

## Backend (`backend/`)

Structure en couches : **routes → (middlewares) → services → SQL paramétré**.

| Dossier | Rôle |
|---|---|
| `src/routes/` | Un router Express par module (`auth`, `medecins`, `patients`, `rendez-vous`, `consultations`, `ordonnances`, `paiements`, `stats`, `specialites`, `admin/users`, `me`, `health`). Chaque route déclare ses rôles via `authorize(...)` et valide l’entrée via zod (`validate` / `validateQuery` / `validateParams`). |
| `src/middleware/` | `authenticate`, `authorize`, `errorHandler` (réponses `{ success, data, message }`, jamais de stack trace en production), `rateLimit` (global 300/15 min/IP sur `/api`, login 10/15 min en production et 100/15 min en développement), `requestLogger` (méthode, URL, statut, durée — jamais de corps ni d’en-tête sensible). |
| `src/services/` | Règles métier et transactions : réservation anti-double-booking (`SELECT … FOR UPDATE`), création de consultation (RDV → `termine`), génération du numéro d’ordonnance `ORD-AAAA-NNNNNN` dans la transaction, règles de paiement (cumul ≤ tarif, `paye` seulement si soldé), agrégations statistiques. |
| `src/validators/` | Schémas zod par module. Zod **retire** les champs inconnus des objets parsés (pas de mass-assignment possible). |
| `src/utils/` | `ApiError`, `ApiResponse` (enveloppe JSON unique), `asyncHandler`. |
| `src/config/` | `env.js` (variables d’environnement, `CORS_ORIGIN` en liste séparée par virgules, refus de démarrer en production sans `JWT_SECRET` ≥ 32 caractères), `db.js` (pool mysql2). |
| `scripts/` | `init-db.js` (rebuild DB, développement uniquement), `seed.js` (comptes réels), `seed-demo.js` (données de démonstration déterministes), `audit-routes.js` (`npm run audit:routes`), `backup-db.js` (`npm run db:backup`), `run-all-tests.js` (`npm run test:all`), suites `test-*.ps1`. |

Sécurité vérifiée par `npm run audit:routes` : les 61 routes sont listées avec leur
chaîne de middlewares ; toute route sans `authenticate` (hors `/api/health`,
`/api/auth/login`, `/api/auth/register`, `GET /`) fait échouer l’audit.

## Frontend (`frontend/`)

| Dossier | Rôle |
|---|---|
| `src/App.jsx` | Routes protégées par rôle via `ProtectedRoute`/`RoleRoute` (403 stylisé « Accès refusé »), 404 stylisée, titres de page par route (`« Patients — Shifa »`), pages lourdes en `React.lazy` (tableaux de bord admin/médecin, Statistiques, détail médecin, charts Recharts, `/design`). |
| `src/pages/` | `admin/`, `medecin/`, `secretaire` (via dashboards), `patient/`, `patients/`, `rendezvous/`, `paiements/`, `auth/`, `dashboards/`. |
| `src/components/` | `ui/` (design system : Button, Card, Dialog, Drawer, Table, Form, Feedback, Spinner…), `layout/` (AppLayout, Sidebar, Topbar, palette de commandes cmdk), `admin/` (éditeur d’horaires), `auth/` (gardes de route), `ErrorBoundary` (page d’erreur 500 stylisée avec « Réessayer »). |
| `src/context/` | `AuthContext` (session, interception globale des 401 → « Session expirée, veuillez vous reconnecter » + retour à la page précédente après reconnexion), `ThemeContext` (clair/sombre persisté). |
| `src/api/axios.js` | Client HTTP : injection du Bearer token, redistribution des 401 vers AuthContext, messages d’erreur français (`getApiErrorMessage`). |
| `src/lib/` | Formatage (montants `U+202F`, dates françaises), calendrier `.ics`, téléchargements, rôles, palette graphique. |

Design system : tokens CSS (variables clair/sombre) dans `src/index.css` +
`tailwind.config.js`, polices Fraunces (titres) et Inter (texte), accent teal
`#0F766E`. Aucune couleur/ police codée en dur hors tokens (sauf le favicon SVG de marque).

## Base de données (`database/schema.sql`)

`clinique_db`, utf8mb4, InnoDB, clés étrangères, 10 tables :

| Table | Contenu essentiel |
|---|---|
| `users` | Comptes d’authentification : identité, `email` unique, `password_hash` (bcrypt, **jamais exposé** par l’API), `role` (`admin`/`medecin`/`secretaire`/`patient`), `actif`. |
| `specialites` | Spécialités médicales (`nom` unique). |
| `medecins` | Données médicales uniquement (`user_id` unique, `specialite_id`, `numero_ordre` unique, `tarif_consultation`, `bio`) — l’identité reste dans `users`. |
| `horaires_medecin` | Horaires hebdomadaires + `duree_creneau_minutes` ; unicité sur la plage complète (plusieurs vacations par jour possibles). |
| `patients` | Dossier patient (`cin` unique si fourni, `groupe_sanguin`, allergies, antécédents, mutuelle) ; `user_id` nullable (patient sans compte portail possible). |
| `rendez_vous` | Plage `date_debut`/`date_fin`, `statut` (`en_attente`, `confirme`, `annule`, `termine`, `absent`), `created_by`. Anti-double-booking en code (verrous + requête de chevauchement). |
| `consultations` | Liée au rendez-vous (`rendez_vous_id` unique = une consultation par RDV), constantes cliniques (tension, poids, taille, température). |
| `ordonnances` / `ordonnance_lignes` | En-tête (`numero` unique `ORD-AAAA-NNNNNN`) + lignes de prescription. |
| `paiements` | Montant, `mode_paiement`, `statut` (`paye`/`partiel`/`impaye`), `encaisses_par`. |

Relations : `users 1—1 medecins`, `users 1—1 patients` (optionnel),
`specialites 1—n medecins`, `medecins 1—n rendez_vous/consultations`,
`patients 1—n rendez_vous/consultations`, `rendez_vous 1—0..1 consultation`,
`consultation 1—n ordonnances/paiements`, `ordonnances 1—n lignes`.

## Flux métier principal

1. Le patient réserve un créneau (ou le secrétaire pour lui) → RDV `en_attente`.
2. Le secrétaire confirme (`confirme`) ; le médecin reçoit le RDV du jour.
3. Le médecin démarre la consultation depuis le RDV → création de la consultation, RDV → `termine`.
4. Le médecin peut créer une ordonnance (numéro séquentiel dans la transaction) et télécharger le PDF (QR code de vérification).
5. Le secrétaire encaisse le paiement (règles : cumul ≤ tarif ; `paye` uniquement si le tarif est couvert), peut imprimer le reçu.
6. L’administrateur suit les chiffres dans Statistiques (`/api/stats/*`).

## Conventions

- Réponses API : `{ success, data, message }` partout ; erreurs métier via `ApiError(status, messageFr)`.
- SQL **100 % paramétré** (`?`) ; les seules interpolations sont des constantes internes (ex. ordre des jours) et des entiers de pagination déjà validés par zod.
- `password_hash` n’est jamais sélectionné dans les réponses publiques ni journalisé.
- Textes UI en français ; code et commentaires en anglais.
