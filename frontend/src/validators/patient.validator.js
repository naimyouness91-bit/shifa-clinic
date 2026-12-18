import { z } from 'zod';

// Messages en français, alignés sur la validation backend.

const optionalText = (max, message) =>
  z.string().trim().max(max, message).optional().or(z.literal(''));

export const GROUPES_SANGUINS = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

export const patientFormSchema = z.object({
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
    .or(z.literal('')),
  date_naissance: z.string().optional().or(z.literal('')),
  sexe: z.enum(['homme', 'femme', 'autre']).optional().or(z.literal('')),
  adresse: optionalText(500, "L'adresse est trop longue."),
  groupe_sanguin: z.enum(GROUPES_SANGUINS).optional().or(z.literal('')),
  allergies: optionalText(2000, 'Les allergies sont trop longues.'),
  antecedents: optionalText(2000, 'Les antécédents sont trop longs.'),
  mutuelle: optionalText(100, 'La mutuelle est trop longue.'),
});

export const updateMyPatientProfileSchema = z.object({
  telephone: z
    .string({ required_error: 'Le téléphone est requis.' })
    .trim()
    .regex(/^[+]?[0-9\s\-()]{8,20}$/, 'Numéro de téléphone invalide.'),
  adresse: z.string().trim().max(500, "L'adresse est trop longue.").optional().or(z.literal('')),
  mutuelle: z.string().trim().max(100, 'La mutuelle est trop longue.').optional().or(z.literal('')),
});

// Build a clean payload (empty strings -> undefined) for API calls.
export function toPatientPayload(values) {
  const payload = {};
  for (const [key, value] of Object.entries(values ?? {})) {
    if (value === '' || value === undefined) continue;
    payload[key] = typeof value === 'string' ? value.trim() : value;
  }
  return payload;
}
