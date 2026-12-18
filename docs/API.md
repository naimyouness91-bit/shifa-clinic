# Shifa — API (base : `/api`)

Conventions :

- **Authentification** : `Authorization: Bearer <JWT>` (sauf endpoints publics marqués « public »).
- **Réponses** : enveloppe unique `{ "success": true, "data": {…}, "message": "…" }` ;
  en erreur `{ "success": false, "data": null, "message": "…" }` avec le code HTTP adapté
  (400 validation, 401 non authentifié / jeton expiré, 403 rôle insuffisant ou hors périmètre,
  404 introuvable, 409 conflit, 429 rate-limit, 500 erreur interne — sans stack trace en production).
- **Pagination** : `?page=1&limit=20` → `data: { …, total, page, limit, total_pages }` selon l’endpoint.
- **Validation** : zod côté serveur ; les champs inconnus du corps sont ignorés (pas de mass-assignment).
- **Rate limits** : 300 requêtes/15 min/IP sur `/api` ; login 10/15 min/IP en production (100 en développement).

Exemple de réponse d’erreur :

```json
{ "success": false, "data": null, "message": "Accès refusé : rôle insuffisant." }
```

---

## Santé

| Méthode | Endpoint | Rôle | Description |
|---|---|---|---|
| GET | `/` | public | Informations de base de l’API |
| GET | `/health` | public | Vérification de l’état du serveur et de la DB |

## Authentification (`/auth`)

| Méthode | Endpoint | Rôle | Corps / paramètres |
|---|---|---|---|
| POST | `/register` | public | `{ nom, prenom, email, password, telephone?, cin?, date_naissance?, sexe? }` — crée le compte **patient** + sa fiche patient (transaction). 409 si e-mail déjà utilisé. |
| POST | `/login` | public (rate-limité) | `{ email, password }` → `{ token, user }`. 401 générique si identifiants invalides, 403 si compte désactivé. |
| GET | `/me` | tout rôle connecté | Profil public de l’utilisateur (avec `patient_id`/`medecin_id` le cas échéant). |
| PATCH | `/password` | tout rôle connecté | `{ currentPassword, newPassword }`. |
| GET | `/admin-check` | admin | Vérifie le rôle admin (utilisé par les tests). |

Exemple — `POST /auth/login` :

```jsonc
// requête
{ "email": "admin@clinique.ma", "password": "Test1234!" }
// réponse 200
{
  "success": true,
  "data": {
    "token": "eyJhbGciOiJIUzI1NiIs…",
    "user": { "id": 1, "nom": "Tazi", "prenom": "Hicham", "email": "admin@clinique.ma", "role": "admin", "actif": true }
  },
  "message": "Connexion réussie."
}
```

## Spécialités (`/specialites`)

| Méthode | Endpoint | Rôle | Corps / paramètres |
|---|---|---|---|
| GET | `/` | connecté | Liste des spécialités (avec compteur de médecins). |
| POST | `/` | admin | `{ nom, description? }` |
| PUT | `/:id` | admin | `{ nom?, description? }` |
| DELETE | `/:id` | admin | 409 si la spécialité est utilisée par des médecins. |

## Utilisateurs admin (`/admin/users`)

Préfixe protégé par `authenticate + authorize('admin')` (toutes les routes).

| Méthode | Endpoint | Rôle | Corps / paramètres |
|---|---|---|---|
| GET | `/` | admin | `?page&limit&search&role&actif` — recherche nom/e-mail, filtres rôle/statut. |
| POST | `/` | admin | `{ nom, prenom, email, password, role, telephone?, actif? }` (création de comptes admin/secrétaire côté UI ; l’API accepte les rôles valides). 409 si e-mail déjà utilisé. |
| PUT | `/:id` | admin | `{ nom?, prenom?, telephone?, role?, actif? }` |
| PATCH | `/:id/password` | admin | `{ password }` — réinitialisation du mot de passe. |
| PATCH | `/:id/actif` | admin | `{ actif: boolean }` — refuser la désactivation de son propre compte (400). **Aucune suppression d’utilisateur.** |

## Médecins (`/medecins`)

| Méthode | Endpoint | Rôle | Corps / paramètres |
|---|---|---|---|
| GET | `/` | connecté | `?search&specialite_id` (+ optionnel `?page&limit&actif`) — `actif=true` exclut les médecins désactivés (non réservables). |
| GET | `/:id` | connecté | Détail d’un médecin. |
| POST | `/` | admin | `{ nom, prenom, email, password, telephone?, specialite_id, numero_ordre, tarif_consultation, bio? }` — crée `users` + `medecins` en transaction. 409 e-mail/numéro d’ordre en double. |
| PUT | `/:id` | admin | Champs médecin modifiables (facturation, spécialité, bio…). |
| PATCH | `/:id/actif` | admin | `{ actif: boolean }` — un médecin désactivé disparaît des créneaux patient. |
| PUT | `/me/profile` | medecin | Profil du médecin connecté (avant `/:id` dans le routeur). |
| GET | `/:id/horaires` | connecté | Horaires hebdomadaires du médecin. |
| PUT | `/:id/horaires` | admin, medecin (soi-même) | `{ horaires: [{ jour_semaine, heure_debut, heure_fin, duree_creneau_minutes }] }` — validation chevauchements/durées. |
| GET | `/:id/creneaux?date=AAAA-MM-JJ` | connecté | Créneaux libres d’un jour (calculés depuis les horaires, hors RDV existants). |

## Patients (`/patients`)

| Méthode | Endpoint | Rôle | Corps / paramètres |
|---|---|---|---|
| GET | `/` | admin, secretaire, medecin | `?page&limit&search&groupe_sanguin` |
| POST | `/` | admin, secretaire | `{ nom, prenom, telephone, cin?, date_naissance?, sexe?, groupe_sanguin?, adresse?, allergies?, antecedents?, mutuelle? }` — fiche sans compte utilisateur possible. |
| GET | `/:id` | admin, secretaire, medecin | Dossier complet (âge calculé, historique de consultations pour les rôles autorisés, prochains RDV). Le secrétaire ne reçoit **pas** les champs médicaux. |
| PUT | `/:id` | admin, secretaire, medecin | Mise à jour filtrée par rôle (champs médicaux réservés). |
| PATCH | `/:id/lier-compte` | admin | Lie la fiche patient à un compte `patient` existant. **Aucun DELETE patient.** |

## Self-service patient (`/me`)

| Méthode | Endpoint | Rôle | Description |
|---|---|---|---|
| GET | `/dossier` | patient | Dossier complet du patient connecté (consultations, ordonnances, paiements). |
| GET | `/paiements` | patient | Paiements du patient connecté. |
| PUT | `/profile` | patient | Met à jour son profil (champs non médicaux uniquement). |

## Rendez-vous (`/rendez-vous`)

| Méthode | Endpoint | Rôle | Corps / paramètres |
|---|---|---|---|
| POST | `/` | patient, secretaire, admin | `{ patient_id? (requis sauf patient connecté), medecin_id, date_debut, motif? }` — transaction anti-double-booking ; 409 en cas de conflit médecin **ou** patient. |
| GET | `/` | connecté (périmètre selon rôle) | `?page&limit&date&date_debut&date_fin&medecin_id&patient_id&statut` |
| GET | `/aujourdhui` | medecin, secretaire, admin | RDV du jour (médecin : les siens uniquement). |
| GET | `/:id` | connecté (propriétaire ou staff) | Détail d’un RDV. |
| PATCH | `/:id/statut` | connecté (matrice de transitions) | `{ statut }` — patient : annulation uniquement, > 2 h avant ; `absent` seulement après l’heure de début ; états terminaux verrouillés. |
| PUT | `/:id/reporter` | secretaire, admin, patient (le sien) | `{ date_debut }` — report avec mêmes contrôles anti-conflit. |

## Consultations (`/consultations`)

| Méthode | Endpoint | Rôle | Corps / paramètres |
|---|---|---|---|
| POST | `/` | medecin | `{ rendez_vous_id, symptomes?, diagnostic?, traitement?, tension?, poids_kg?, taille_cm?, temperature?, notes? }` — `patient_id`/`medecin_id` déduits du RDV (jamais du corps) ; le RDV passe à `termine`. Une consultation par RDV (409). |
| GET | `/` | admin, medecin, patient | `?page&limit&patient_id&medecin_id&date_debut&date_fin` — médecin : les siennes ; patient : les siennes. |
| GET | `/:id` | admin, medecin (propriétaire), patient (propriétaire) | Détail. |
| PUT | `/:id` | medecin (propriétaire) | Modification dans un délai de 24 h après création. |
| GET | `/:id/solde` | secretaire, admin, medecin, patient | `{ tarif, total_paye, reste, statut_calcule }` pour la consultation. |
| POST | `/:id/ordonnance` | medecin (propriétaire) | `{ remarques?, lignes: [{ medicament, dosage?, frequence?, duree?, instructions? }] }` — numéro `ORD-AAAA-NNNNNN` généré dans la transaction. |

Exemple — `POST /consultations` :

```jsonc
// requête (médecin connecté, RDV confirmé)
{ "rendez_vous_id": 42, "symptomes": "Fièvre depuis 2 jours", "diagnostic": "Grippe",
  "tension": "12/8", "poids_kg": 70.5, "temperature": 38.2 }
// réponse 201
{ "success": true, "data": { "consultation": { "id": 17, "rendez_vous_id": 42, "patient_id": 5, "medecin_id": 2 } },
  "message": "Consultation créée." }
```

## Ordonnances (`/ordonnances`)

| Méthode | Endpoint | Rôle | Corps / paramètres |
|---|---|---|---|
| GET | `/` | admin, medecin, patient | Liste (périmètre selon le rôle). |
| GET | `/:id` | admin, medecin, patient (propriétaires) | Détail avec lignes. |
| GET | `/:id/pdf` | admin, medecin, patient (propriétaires) | PDF A5 de l’ordonnance (binaire `application/pdf`, QR code). |
| PUT | `/:id` | medecin (propriétaire) | Mise à jour (remarques + lignes). |

## Paiements (`/paiements`)

| Méthode | Endpoint | Rôle | Corps / paramètres |
|---|---|---|---|
| POST | `/` | secretaire, admin | `{ consultation_id, montant, mode_paiement, statut?, reference? }` — cohérence tarif : le cumul payé ne peut dépasser le tarif (409) ; `paye` seulement si le tarif est intégralement couvert. |
| GET | `/` | secretaire, admin | `?page&limit&consultation_id&patient_id&statut` |
| GET | `/a-encaisser` | secretaire, admin | Consultations avec reste à payer (`?page&limit&search&medecin_id&date_debut&date_fin`), champs non médicaux uniquement pour le secrétaire. |
| GET | `/:id` | admin, secretaire, medecin, patient | Détail (propriétaire pour patient/médecin concernés). |
| PATCH | `/:id/statut` | admin | `{ statut }` — correction manuelle du statut (admin uniquement). |

## Statistiques (`/stats`)

| Méthode | Endpoint | Rôle | Paramètres |
|---|---|---|---|
| GET | `/overview` | admin | Totaux (patients, médecins actifs, RDV du mois, revenus du mois, impayés). |
| GET | `/revenus-mensuels` | admin | `?mois=N` (défaut 6) — série mensuelle sans trou (revenus = `paye` + `partiel`). |
| GET | `/consultations-par-medecin` | admin | `?date_debut&date_fin` |
| GET | `/rdv-par-statut` | admin | `?date_debut&date_fin` — comptes par statut, zéros inclus. |
| GET | `/rdv-par-jour` | admin | `?jours=N` — série quotidienne sans trou. |
| GET | `/top-specialites` | admin | `?date_debut&date_fin` |
| GET | `/medecin` | medecin | Statistiques du médecin connecté (RDV du jour, consultations du mois, revenus, patients vus). |

Définitions : les comptes de RDV excluent `annule` (sauf `/rdv-par-statut`) ;
revenus = paiements `paye` + `partiel` ; impayé total = Σ max(tarif − payé, 0) par consultation.

## Audit des routes

```powershell
cd backend
npm run audit:routes   # liste les 61 routes + middlewares ; échoue si une route protégée perd authenticate
```
