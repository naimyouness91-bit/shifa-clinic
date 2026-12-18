import { z } from 'zod';
import { isValidDateOnly, isValidAppointmentDateTime } from '../utils/datetime.js';

// All messages in French. Column names = schema.sql (rendez_vous).

export const dateOnlySchema = z
  .string({ required_error: 'La date est requise.' })
  .trim()
  .refine(isValidDateOnly, 'Format de date invalide (AAAA-MM-JJ attendu).');

export const appointmentDateTimeSchema = z
  .string({ required_error: 'La date et l\'heure de début sont requises.' })
  .trim()
  .refine(isValidAppointmentDateTime, "Format de date invalide (ex. 2026-12-16T09:00:00).");

const positiveId = (label) =>
  z.coerce
    .number({ invalid_type_error: `${label} est invalide.` })
    .int(`${label} doit être un entier.`)
    .positive(`${label} doit être positif.`);

export const creneauxQuerySchema = z.object({
  date: dateOnlySchema,
});

export const createRendezVousSchema = z.object({
  // Optional here: required by the service for secretaire/admin,
  // forced from the token for patients.
  patient_id: positiveId("L'identifiant du patient").optional(),
  medecin_id: positiveId("L'identifiant du médecin"),
  date_debut: appointmentDateTimeSchema,
  motif: z.string().trim().max(255, 'Le motif est trop long.').optional().nullable(),
});

export const listRendezVousQuerySchema = z.object({
  page: z.coerce.number().int('La page doit être un entier.').min(1, 'La page doit être au moins 1.').default(1),
  limit: z.coerce
    .number()
    .int('La limite doit être un entier.')
    .min(1, 'La limite doit être au moins 1.')
    .max(100, 'La limite ne peut pas dépasser 100.')
    .default(20),
  date: dateOnlySchema.optional(),
  date_debut: appointmentDateTimeSchema.optional(),
  date_fin: appointmentDateTimeSchema.optional(),
  medecin_id: positiveId("L'identifiant du médecin").optional(),
  patient_id: positiveId("L'identifiant du patient").optional(),
  statut: z
    .enum(['en_attente', 'confirme', 'annule', 'termine', 'absent'], {
      errorMap: () => ({ message: 'Statut invalide.' }),
    })
    .optional(),
  // Sort direction whitelist (default ASC in the service).
  ordre: z
    .enum(['asc', 'desc'], {
      errorMap: () => ({ message: 'Ordre de tri invalide.' }),
    })
    .optional(),
});

export const agendaQuerySchema = z.object({
  date: dateOnlySchema,
});

export const statutSchema = z.object({
  statut: z.enum(['en_attente', 'confirme', 'annule', 'termine', 'absent'], {
    errorMap: () => ({ message: 'Statut invalide.' }),
  }),
});

export const reporterSchema = z.object({
  date_debut: z
    .string({ required_error: 'La nouvelle date et heure de début sont requises.' })
    .trim()
    .refine(isValidAppointmentDateTime, "Format de date invalide (ex. 2026-12-16T09:00:00)."),
});
