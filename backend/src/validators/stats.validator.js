import { z } from 'zod';
import { isValidDateOnly, parseAppointmentDateTime } from '../utils/datetime.js';

// Date-range bounds accept "YYYY-MM-DD" (start/end of day) or a full
// datetime; they are normalized to wall-clock strings "YYYY-MM-DD HH:mm:ss".
function rangeBound(isEnd) {
  return z
    .string()
    .trim()
    .transform((value, ctx) => {
      if (isValidDateOnly(value)) {
        return isEnd ? `${value} 23:59:59` : `${value} 00:00:00`;
      }
      const parsed = parseAppointmentDateTime(value);
      if (!parsed) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Format de date invalide (AAAA-MM-JJ ou date complète).',
        });
        return z.NEVER;
      }
      return parsed.wall;
    })
    .optional();
}

export const statsRangeQuerySchema = z
  .object({
    date_debut: rangeBound(false),
    date_fin: rangeBound(true),
  })
  .refine(
    (v) => !v.date_debut || !v.date_fin || v.date_debut <= v.date_fin,
    'La date de début doit être avant la date de fin.'
  );

// Period endpoints (/stats/periode, /stats/frequentation): both bounds
// are required (unlike the optional range endpoints above).
export const periodeQuerySchema = z
  .object({
    date_debut: rangeBound(false),
    date_fin: rangeBound(true),
  })
  .refine((v) => Boolean(v.date_debut && v.date_fin), 'Les dates de début et de fin sont requises.')
  .refine(
    (v) => !v.date_debut || !v.date_fin || v.date_debut <= v.date_fin,
    'La date de début doit être avant la date de fin.'
  );

export const revenusMensuelsQuerySchema = z.object({
  mois: z.coerce
    .number()
    .int("Le nombre de mois doit être un entier.")
    .min(1, 'Le nombre de mois doit être au moins 1.')
    .max(60, 'Le nombre de mois ne peut pas dépasser 60.')
    .default(12),
});

export const rdvParJourQuerySchema = z.object({
  jours: z.coerce
    .number()
    .int('Le nombre de jours doit être un entier.')
    .min(1, 'Le nombre de jours doit être au moins 1.')
    .max(366, 'Le nombre de jours ne peut pas dépasser 366.')
    .default(30),
});
