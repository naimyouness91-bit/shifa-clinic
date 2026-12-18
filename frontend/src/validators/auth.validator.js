import { z } from 'zod';

// Messages en français, alignés sur la validation backend.

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string({ required_error: 'Le mot de passe actuel est requis.' })
      .min(1, 'Le mot de passe actuel est requis.'),
    newPassword: z
      .string({ required_error: 'Le nouveau mot de passe est requis.' })
      .min(8, 'Le nouveau mot de passe doit contenir au moins 8 caractères.'),
    confirmPassword: z.string({ required_error: 'La confirmation est requise.' }).min(1, 'La confirmation est requise.'),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'Les mots de passe ne correspondent pas.',
  });

export const loginSchema = z.object({
  email: z
    .string({ required_error: "L'email est requis." })
    .trim()
    .email("Format d'email invalide."),
  password: z
    .string({ required_error: 'Le mot de passe est requis.' })
    .min(1, 'Le mot de passe est requis.'),
});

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
    .email("Format d'email invalide.")
    .max(255, "L'email est trop long."),
  telephone: z
    .string({ required_error: 'Le téléphone est requis.' })
    .trim()
    .regex(/^[+]?[0-9\s\-()]{8,20}$/, 'Numéro de téléphone invalide.'),
  password: z
    .string({ required_error: 'Le mot de passe est requis.' })
    .min(8, 'Le mot de passe doit contenir au moins 8 caractères.'),
  cin: z
    .string()
    .trim()
    .max(20, 'Le CIN est trop long.')
    .regex(/^[A-Za-z0-9-]+$/, 'CIN invalide.')
    .optional()
    .or(z.literal('')),
  date_naissance: z.string().optional().or(z.literal('')),
  sexe: z.enum(['homme', 'femme', 'autre']).optional().or(z.literal('')),
});
