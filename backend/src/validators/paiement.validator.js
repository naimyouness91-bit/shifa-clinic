import { z } from 'zod';
import { appointmentDateTimeSchema } from './rendezVous.validator.js';
import { isValidDateOnly, parseAppointmentDateTime } from '../utils/datetime.js';

// All messages in French. Column names = schema.sql exactly.

const positiveId = (label) =>
  z.coerce
    .number({ invalid_type_error: `${label} est invalide.` })
    .int(`${label} doit être un entier.`)
    .positive(`${label} doit être positif.`);

const moneySchema = z.coerce
  .number({ invalid_type_error: 'Le montant doit être un nombre.' })
  .max(99999999.99, 'Le montant est trop élevé.')
  .refine((v) => v > 0, 'Le montant doit être supérieur à 0.')
  .transform((v) => Math.round(v * 100) / 100);

export const modePaiementSchema = z.enum(
  ['especes', 'carte', 'cheque', 'virement', 'mutuelle'],
  { errorMap: () => ({ message: 'Mode de paiement invalide.' }) }
);

export const statutPaiementSchema = z.enum(['paye', 'partiel', 'impaye'], {
  errorMap: () => ({ message: 'Statut invalide.' }),
});

export const createPaiementSchema = z.object({
  consultation_id: positiveId('La consultation'),
  montant: moneySchema,
  mode_paiement: modePaiementSchema,
  statut: statutPaiementSchema.optional().default('impaye'),
  reference: z.string().trim().max(100, 'La référence est trop longue.').optional().nullable(),
});

export const patchPaiementStatutSchema = z.object({
  statut: statutPaiementSchema,
});

const sortAEncaisserSchema = z.enum(['anciennete', 'reste', 'patient'], {
  errorMap: () => ({ message: 'Tri invalide.' }),
});

const ancienneteMinJoursSchema = z.coerce
  .number({ invalid_type_error: "L'ancienneté est invalide." })
  .int("L'ancienneté doit être un entier.")
  .refine((v) => v === 30 || v === 90, "L'ancienneté doit être 30 ou 90 jours.");

export const aEncaisserQuerySchema = z.object({
  page: z.coerce.number().int('La page doit être un entier.').min(1, 'La page doit être au moins 1.').default(1),
  limit: z.coerce
    .number()
    .int('La limite doit être un entier.')
    .min(1, 'La limite doit être au moins 1.')
    .max(100, 'La limite ne peut pas dépasser 100.')
    .default(20),
  search: z.string().trim().max(100, 'La recherche est trop longue.').optional(),
  patient_id: positiveId('Le patient').optional(),
  medecin_id: positiveId('Le médecin').optional(),
  date_debut: appointmentDateTimeSchema.optional(),
  date_fin: appointmentDateTimeSchema.optional(),
  anciennete_min_jours: ancienneteMinJoursSchema.optional(),
  statut: z.enum(['impaye', 'partiel'], { errorMap: () => ({ message: 'Statut invalide.' }) }).optional(),
  sort: sortAEncaisserSchema.default('anciennete'),
});

export const listPaiementsQuerySchema = z.object({
  page: z.coerce.number().int('La page doit être un entier.').min(1, 'La page doit être au moins 1.').default(1),
  limit: z.coerce
    .number()
    .int('La limite doit être un entier.')
    .min(1, 'La limite doit être au moins 1.')
    .max(100, 'La limite ne peut pas dépasser 100.')
    .default(20),
  consultation_id: positiveId('La consultation').optional(),
  patient_id: positiveId('Le patient').optional(),
  medecin_id: positiveId('Le médecin').optional(),
  statut: statutPaiementSchema.optional(),
  mode_paiement: modePaiementSchema.optional(),
  date_debut: appointmentDateTimeSchema.optional(),
  date_fin: appointmentDateTimeSchema.optional(),
});
