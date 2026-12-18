import { z } from 'zod';
import { actifQuerySchema } from './common.validator.js';

const emailSchema = z
  .string({ required_error: "L'email est requis." })
  .trim()
  .toLowerCase()
  .email("Format d'email invalide.")
  .max(255, "L'email est trop long.");

const telephoneSchema = z
  .string()
  .trim()
  .regex(/^[+]?[0-9\s\-()]{8,20}$/, 'Numéro de téléphone invalide.');

const roleSchema = z.enum(['admin', 'medecin', 'secretaire', 'patient'], {
  errorMap: () => ({ message: "Le rôle doit être 'admin', 'medecin', 'secretaire' ou 'patient'." }),
});

export const listUsersQuerySchema = z.object({
  page: z.coerce.number().int("La page doit être un entier.").min(1, 'La page doit être au moins 1.').default(1),
  limit: z.coerce
    .number()
    .int('La limite doit être un entier.')
    .min(1, 'La limite doit être au moins 1.')
    .max(100, 'La limite ne peut pas dépasser 100.')
    .default(20),
  search: z.string().trim().max(100, 'La recherche est trop longue.').optional(),
  role: roleSchema.optional(),
  actif: actifQuerySchema,
  // groupe: 'equipe' (admin+secretaire+medecin), 'patients', 'tous'
  groupe: z.enum(['equipe', 'patients', 'tous'], {
    errorMap: () => ({ message: "Le paramètre groupe doit être 'equipe', 'patients' ou 'tous'." }),
  }).optional(),
  // connexion: 'jamais' (jamais connecté), 'plus_30j' (> 30 jours), 'tous'
  connexion: z.enum(['jamais', 'plus_30j', 'tous'], {
    errorMap: () => ({ message: "Le paramètre connexion doit être 'jamais', 'plus_30j' ou 'tous'." }),
  }).optional(),
  // sort: whitelist (nom, role, cree_le, derniere_connexion)
  sort: z.enum(['nom', 'role', 'cree_le', 'derniere_connexion'], {
    errorMap: () => ({ message: "Le tri demandé est invalide." }),
  }).optional(),
  ordre: z.enum(['asc', 'desc'], {
    errorMap: () => ({ message: "L'ordre doit être 'asc' ou 'desc'." }),
  }).optional(),
});

export const createUserSchema = z.object({
  nom: z
    .string({ required_error: 'Le nom est requis.' })
    .trim()
    .min(2, 'Le nom doit contenir au moins 2 caractères.')
    .max(100, 'Le nom est trop long.'),
  prenom: z
    .string({ required_error: 'Le prénom est requis.' })
    .trim()
    .min(2, 'Le prénom doit contenir au moins 2 caractères.')
    .max(100, 'Le prénom est trop long.'),
  email: emailSchema,
  password: z
    .string({ required_error: 'Le mot de passe est requis.' })
    .min(8, 'Le mot de passe doit contenir au moins 8 caractères.'),
  role: roleSchema,
  telephone: telephoneSchema.optional().nullable(),
  actif: z.boolean({ invalid_type_error: 'Le champ actif doit être vrai ou faux.' }).optional(),
});

export const updateUserSchema = z
  .object({
    nom: z.string().trim().min(2, 'Le nom doit contenir au moins 2 caractères.').max(100, 'Le nom est trop long.').optional(),
    prenom: z.string().trim().min(2, 'Le prénom doit contenir au moins 2 caractères.').max(100, 'Le prénom est trop long.').optional(),
    telephone: telephoneSchema.optional().nullable(),
    role: roleSchema.optional(),
    actif: z.boolean({ invalid_type_error: 'Le champ actif doit être vrai ou faux.' }).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucune donnée à modifier.');

export const resetPasswordSchema = z.object({
  password: z
    .string({ required_error: 'Le nouveau mot de passe est requis.' })
    .min(8, 'Le mot de passe doit contenir au moins 8 caractères.'),
});
