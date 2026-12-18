import { z } from 'zod';

// GET /api/reservation/specialites takes no query parameter.
export const reservationSpecialitesQuerySchema = z.object({}).strict();

// GET /api/reservation/medecins: optional specialty filter + name search.
export const reservationMedecinsQuerySchema = z.object({
  specialite_id: z.coerce
    .number({ invalid_type_error: "L'identifiant de spécialité est invalide." })
    .int("L'identifiant de spécialité doit être un entier.")
    .positive("L'identifiant de spécialité doit être positif.")
    .optional(),
  q: z.string().trim().max(100, 'La recherche est trop longue.').optional(),
});
