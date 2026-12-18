import { z } from 'zod';

// All validation messages are in French (API visible to users).

export const registerSchema = z.object({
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
  email: z
    .string({ required_error: "L'email est requis." })
    .trim()
    .toLowerCase()
    .email("Format d'email invalide.")
    .max(255, "L'email est trop long."),
  password: z
    .string({ required_error: 'Le mot de passe est requis.' })
    .min(8, 'Le mot de passe doit contenir au moins 8 caractères.'),
  telephone: z
    .string({ required_error: 'Le téléphone est requis.' })
    .trim()
    .regex(/^[+]?[0-9\s\-()]{8,20}$/, 'Numéro de téléphone invalide.'),
  cin: z
    .string()
    .trim()
    .max(20, 'Le CIN est trop long.')
    .regex(/^[A-Za-z0-9-]+$/, 'CIN invalide.')
    .optional()
    .nullable(),
  date_naissance: z
    .string()
    .trim()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La date de naissance doit être au format AAAA-MM-JJ.')
    .refine((value) => {
      const date = new Date(`${value}T00:00:00`);
      return !Number.isNaN(date.getTime()) && date <= new Date();
    }, 'Date de naissance invalide.')
    .optional()
    .nullable(),
  sexe: z
    .enum(['homme', 'femme', 'autre'], {
      errorMap: () => ({ message: "Le sexe doit être 'homme', 'femme' ou 'autre'." }),
    })
    .optional()
    .nullable(),
});

export const changePasswordSchema = z.object({
  currentPassword: z
    .string({ required_error: 'Le mot de passe actuel est requis.' })
    .min(1, 'Le mot de passe actuel est requis.'),
  newPassword: z
    .string({ required_error: 'Le nouveau mot de passe est requis.' })
    .min(8, 'Le nouveau mot de passe doit contenir au moins 8 caractères.'),
});

export const loginSchema = z.object({
  email: z
    .string({ required_error: "L'email est requis." })
    .trim()
    .toLowerCase()
    .email("Format d'email invalide."),
  password: z
    .string({ required_error: 'Le mot de passe est requis.' })
    .min(1, 'Le mot de passe est requis.'),
});
