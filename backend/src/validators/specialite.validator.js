import { z } from 'zod';

export const listSpecialitesQuerySchema = z.object({
  // Admin-only enrichment (ignored for other roles in the service).
  include: z
    .enum(['details'], {
      errorMap: () => ({ message: "Le paramètre include doit valoir 'details'." }),
    })
    .optional(),
});

export const createSpecialiteSchema = z.object({
  nom: z
    .string({ required_error: 'Le nom de la spécialité est requis.' })
    .trim()
    .min(2, 'Le nom de la spécialité doit contenir au moins 2 caractères.')
    .max(100, 'Le nom de la spécialité est trop long.'),
  description: z
    .string()
    .trim()
    .max(200, 'La description ne doit pas dépasser 200 caractères.')
    .optional()
    .nullable(),
});

export const updateSpecialiteSchema = z
  .object({
    nom: z
      .string()
      .trim()
      .min(2, 'Le nom de la spécialité doit contenir au moins 2 caractères.')
      .max(100, 'Le nom de la spécialité est trop long.')
      .optional(),
    description: z
      .string()
      .trim()
      .max(200, 'La description ne doit pas dépasser 200 caractères.')
      .optional()
      .nullable(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucune donnée à modifier.');
