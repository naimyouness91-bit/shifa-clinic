import { z } from 'zod';
import { appointmentDateTimeSchema } from './rendezVous.validator.js';

// All messages in French. Column names = schema.sql exactly.

const tensionSchema = z
  .string()
  .trim()
  .regex(/^\d{1,3}\/\d{1,3}$/, 'Format de tension invalide (ex. 12/8 ou 120/80).')
  .optional()
  .nullable();

const clinicalFields = {
  symptomes: z.string().trim().max(5000, 'Les symptômes sont trop longs.').optional().nullable(),
  diagnostic: z.string().trim().max(5000, 'Le diagnostic est trop long.').optional().nullable(),
  traitement: z.string().trim().max(5000, 'Le traitement est trop long.').optional().nullable(),
  tension: tensionSchema,
  poids_kg: z.coerce
    .number({ invalid_type_error: 'Le poids doit être un nombre.' })
    .min(0, 'Le poids doit être entre 0 et 500 kg.')
    .max(500, 'Le poids doit être entre 0 et 500 kg.')
    .optional()
    .nullable(),
  taille_cm: z.coerce
    .number({ invalid_type_error: 'La taille doit être un nombre.' })
    .min(30, 'La taille doit être entre 30 et 250 cm.')
    .max(250, 'La taille doit être entre 30 et 250 cm.')
    .optional()
    .nullable(),
  temperature: z.coerce
    .number({ invalid_type_error: 'La température doit être un nombre.' })
    .min(30, 'La température doit être entre 30 et 45 °C.')
    .max(45, 'La température doit être entre 30 et 45 °C.')
    .optional()
    .nullable(),
  notes: z.string().trim().max(5000, 'Les notes sont trop longues.').optional().nullable(),
};

export const createConsultationSchema = z.object({
  rendez_vous_id: z.coerce
    .number({ required_error: 'Le rendez-vous est requis.', invalid_type_error: 'Le rendez-vous est invalide.' })
    .int("L'identifiant du rendez-vous doit être un entier.")
    .positive("L'identifiant du rendez-vous doit être positif."),
  ...clinicalFields,
});

export const updateConsultationSchema = z
  .object({ ...clinicalFields })
  .refine((v) => Object.keys(v).length > 0, 'Aucune donnée à modifier.');

export const listConsultationsQuerySchema = z.object({
  page: z.coerce.number().int('La page doit être un entier.').min(1, 'La page doit être au moins 1.').default(1),
  limit: z.coerce
    .number()
    .int('La limite doit être un entier.')
    .min(1, 'La limite doit être au moins 1.')
    .max(100, 'La limite ne peut pas dépasser 100.')
    .default(20),
  patient_id: z.coerce.number().int("L'identifiant du patient doit être un entier.").positive("L'identifiant du patient doit être positif.").optional(),
  medecin_id: z.coerce.number().int("L'identifiant du médecin doit être un entier.").positive("L'identifiant du médecin doit être positif.").optional(),
  specialite_id: z.coerce.number().int("L'identifiant de la spécialité doit être un entier.").positive("L'identifiant de la spécialité doit être positif.").optional(),
  avec_ordonnance: z
    .enum(['oui', 'non'], { errorMap: () => ({ message: "Le filtre ordonnance doit valoir 'oui' ou 'non'." }) })
    .optional(),
  statut_paiement: z
    .enum(['paye', 'partiel', 'impaye'], { errorMap: () => ({ message: 'Statut de paiement invalide.' }) })
    .optional(),
  ordre: z
    .enum(['asc', 'desc'], { errorMap: () => ({ message: "Ordre invalide ('asc' ou 'desc')." }) })
    .optional()
    .default('desc'),
  date_debut: appointmentDateTimeSchema.optional(),
  date_fin: appointmentDateTimeSchema.optional(),
});

// --- Ordonnances ------------------------------------------------------------

export const ligneSchema = z.object({
  medicament: z
    .string({ required_error: 'Le médicament est requis.' })
    .trim()
    .min(1, 'Le médicament est requis.')
    .max(255, 'Le nom du médicament est trop long.'),
  dosage: z.string().trim().max(100, 'Le dosage est trop long.').optional().nullable(),
  frequence: z.string().trim().max(100, 'La fréquence est trop longue.').optional().nullable(),
  duree: z.string().trim().max(100, 'La durée est trop longue.').optional().nullable(),
  instructions: z.string().trim().max(1000, 'Les instructions sont trop longues.').optional().nullable(),
});

const lignesSchema = z
  .array(ligneSchema, { required_error: 'Les lignes de l\'ordonnance sont requises.' })
  .min(1, 'L\'ordonnance doit contenir au moins 1 ligne.')
  .max(20, "L'ordonnance ne peut pas dépasser 20 lignes.");

export const createOrdonnanceSchema = z.object({
  remarques: z.string().trim().max(2000, 'Les remarques sont trop longues.').optional().nullable(),
  lignes: lignesSchema,
});

export const updateOrdonnanceSchema = z.object({
  remarques: z.string().trim().max(2000, 'Les remarques sont trop longues.').optional().nullable(),
  lignes: lignesSchema,
});

export const listOrdonnancesQuerySchema = z.object({
  page: z.coerce.number().int('La page doit être un entier.').min(1, 'La page doit être au moins 1.').default(1),
  limit: z.coerce
    .number()
    .int('La limite doit être un entier.')
    .min(1, 'La limite doit être au moins 1.')
    .max(100, 'La limite ne peut pas dépasser 100.')
    .default(20),
  patient_id: z.coerce.number().int("L'identifiant du patient doit être un entier.").positive("L'identifiant du patient doit être positif.").optional(),
});
