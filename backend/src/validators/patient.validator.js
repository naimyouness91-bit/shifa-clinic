import { z } from 'zod';

// All validation messages in French. Column names = schema.sql exactly.

const nomSchema = z
  .string({ required_error: 'Le nom est requis.' })
  .trim()
  .min(2, 'Le nom doit contenir au moins 2 caractères.')
  .max(100, 'Le nom est trop long.');

const prenomSchema = z
  .string({ required_error: 'Le prénom est requis.' })
  .trim()
  .min(2, 'Le prénom doit contenir au moins 2 caractères.')
  .max(100, 'Le prénom est trop long.');

const telephoneSchema = z
  .string({ required_error: 'Le téléphone est requis.' })
  .trim()
  .regex(/^[+]?[0-9\s\-()]{8,20}$/, 'Numéro de téléphone invalide.');

const cinSchema = z
  .string()
  .trim()
  .max(20, 'Le CIN est trop long.')
  .regex(/^[A-Za-z0-9-]+$/, 'CIN invalide.')
  .optional()
  .nullable();

const dateNaissanceSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'La date de naissance doit être au format AAAA-MM-JJ.')
  .refine((value) => {
    const date = new Date(`${value}T00:00:00`);
    return !Number.isNaN(date.getTime()) && date <= new Date();
  }, 'Date de naissance invalide.')
  .optional()
  .nullable();

const sexeSchema = z
  .enum(['homme', 'femme', 'autre'], {
    errorMap: () => ({ message: "Le sexe doit être 'homme', 'femme' ou 'autre'." }),
  })
  .optional()
  .nullable();

const groupeSanguinSchema = z
  .enum(['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'], {
    errorMap: () => ({ message: 'Groupe sanguin invalide.' }),
  })
  .optional()
  .nullable();

const adresseSchema = z.string().trim().max(500, "L'adresse est trop longue.").optional().nullable();
const allergiesSchema = z.string().trim().max(2000, 'Les allergies sont trop longues.').optional().nullable();
const antecedentsSchema = z.string().trim().max(2000, 'Les antécédents sont trop longs.').optional().nullable();
const mutuelleSchema = z.string().trim().max(100, 'La mutuelle est trop longue.').optional().nullable();

export const listPatientsQuerySchema = z.object({
  page: z.coerce.number().int('La page doit être un entier.').min(1, 'La page doit être au moins 1.').default(1),
  limit: z.coerce
    .number()
    .int('La limite doit être un entier.')
    .min(1, 'La limite doit être au moins 1.')
    .max(100, 'La limite ne peut pas dépasser 100.')
    .default(20),
  search: z.string().trim().max(100, 'La recherche est trop longue.').optional(),
  // Tolerate an unencoded '+' in the URL (?groupe_sanguin=O+ decodes to "O ").
  groupe_sanguin: z.preprocess(
    (v) => (typeof v === 'string' ? v.replace(/\s+$/, '+') : v),
    groupeSanguinSchema
  ),
  // Sort whitelist (service maps these to fixed ORDER BY clauses; user
  // input never reaches ORDER BY raw).
  tri: z
    .enum(['nom', 'age', 'groupe_sanguin', 'derniere_visite'], {
      errorMap: () => ({ message: 'Critère de tri invalide.' }),
    })
    .optional()
    .default('nom'),
  ordre: z
    .enum(['asc', 'desc'], { errorMap: () => ({ message: "Ordre de tri invalide ('asc' ou 'desc')." }) })
    .optional()
    .default('asc'),
  compte: z
    .enum(['actif', 'desactive', 'aucun'], {
      errorMap: () => ({ message: 'Filtre compte invalide.' }),
    })
    .optional(),
});

export const createPatientSchema = z.object({
  nom: nomSchema,
  prenom: prenomSchema,
  telephone: telephoneSchema,
  cin: cinSchema,
  date_naissance: dateNaissanceSchema,
  sexe: sexeSchema,
  adresse: adresseSchema,
  groupe_sanguin: groupeSanguinSchema,
  allergies: allergiesSchema,
  antecedents: antecedentsSchema,
  mutuelle: mutuelleSchema,
});

// All fields optional here: the service strips fields the caller's role
// may not change (identity/contact vs medical), see patient.service.js.
export const updatePatientSchema = z
  .object({
    nom: nomSchema.optional(),
    prenom: prenomSchema.optional(),
    telephone: telephoneSchema.optional(),
    cin: cinSchema,
    date_naissance: dateNaissanceSchema,
    sexe: sexeSchema,
    adresse: adresseSchema,
    groupe_sanguin: groupeSanguinSchema,
    allergies: allergiesSchema,
    antecedents: antecedentsSchema,
    mutuelle: mutuelleSchema,
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucune donnée à modifier.');

export const lierCompteSchema = z.object({
  user_id: z.coerce
    .number({ required_error: "L'identifiant du compte est requis.", invalid_type_error: "L'identifiant du compte est invalide." })
    .int("L'identifiant du compte doit être un entier.")
    .positive("L'identifiant du compte doit être positif."),
});

// GET /api/me/accueil takes no query parameter.
export const accueilQuerySchema = z.object({}).strict();

// Patient self-service: telephone / adresse / mutuelle ONLY.
export const updateMyPatientProfileSchema = z
  .object({
    telephone: telephoneSchema.optional(),
    adresse: adresseSchema,
    mutuelle: mutuelleSchema,
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucune donnée à modifier.');
