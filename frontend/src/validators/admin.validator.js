import { z } from 'zod';

// Schémas des pages admin (messages en français, alignés sur l'API).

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

const emailSchema = z
  .string({ required_error: "L'email est requis." })
  .trim()
  .email("Format d'email invalide.")
  .max(255, "L'email est trop long.");

const telephoneSchema = z
  .string()
  .trim()
  .regex(/^[+]?[0-9\s\-()]{8,20}$/, 'Numéro de téléphone invalide.')
  .optional()
  .or(z.literal(''));

const passwordSchema = z
  .string({ required_error: 'Le mot de passe est requis.' })
  .min(8, 'Le mot de passe doit contenir au moins 8 caractères.');

const positiveId = (label) =>
  z.coerce
    .number({ invalid_type_error: `${label} est invalide.` })
    .int(`${label} doit être un entier.`)
    .positive(`${label} doit être positif.`);

const tarifSchema = z.preprocess(
  (v) => (typeof v === 'string' ? Number(v.trim().replace(/\s/g, '').replace(',', '.')) : v),
  z
    .number({ invalid_type_error: 'Le tarif doit être un nombre.' })
    .min(0, 'Le tarif ne peut pas être négatif.')
    .max(99999999.99, 'Le tarif est trop élevé.')
);

export const createMedecinSchema = z.object({
  nom: nomSchema,
  prenom: prenomSchema,
  email: emailSchema,
  password: passwordSchema,
  specialite_id: positiveId('La spécialité'),
  numero_ordre: z
    .string({ required_error: "Le numéro d'ordre est requis." })
    .trim()
    .min(3, "Le numéro d'ordre est trop court.")
    .max(50, "Le numéro d'ordre est trop long."),
  tarif_consultation: tarifSchema,
  telephone: telephoneSchema,
  bio: z.string().trim().max(2000, 'La bio est trop longue.').optional().or(z.literal('')),
});

export const updateMedecinSchema = z
  .object({
    nom: nomSchema.optional(),
    prenom: prenomSchema.optional(),
    email: emailSchema.optional(),
    telephone: telephoneSchema,
    specialite_id: positiveId('La spécialité').optional(),
    numero_ordre: z
      .string()
      .trim()
      .min(3, "Le numéro d'ordre est trop court.")
      .max(50, "Le numéro d'ordre est trop long.")
      .optional(),
    tarif_consultation: tarifSchema.optional(),
    bio: z.string().trim().max(2000, 'La bio est trop longue.').optional().or(z.literal('')),
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucune donnée à modifier.');

export const specialiteSchema = z.object({
  nom: z
    .string({ required_error: 'Le nom de la spécialité est requis.' })
    .trim()
    .min(2, 'Le nom doit contenir au moins 2 caractères.')
    .max(100, 'Le nom est trop long.'),
  description: z
    .string()
    .trim()
    .max(200, 'La description ne doit pas dépasser 200 caractères.')
    .optional()
    .or(z.literal('')),
});

export const createUserSchema = z.object({
  nom: nomSchema,
  prenom: prenomSchema,
  email: emailSchema,
  password: passwordSchema,
  role: z.enum(['admin', 'secretaire'], {
    errorMap: () => ({ message: 'Seuls les rôles admin et secrétaire sont créables ici.' }),
  }),
  telephone: telephoneSchema,
});

export const updateUserSchema = z.object({
  nom: nomSchema.optional(),
  prenom: prenomSchema.optional(),
  telephone: telephoneSchema,
  role: z.enum(['admin', 'medecin', 'secretaire', 'patient'], {
    errorMap: () => ({ message: 'Rôle invalide.' }),
  }),
  actif: z.boolean({ invalid_type_error: 'Le champ actif doit être vrai ou faux.' }).optional(),
});

export const resetPasswordSchema = z.object({
  password: passwordSchema,
});
