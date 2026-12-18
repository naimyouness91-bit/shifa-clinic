import { z } from 'zod';

// Shared schemas. All messages in French.

export const idParamSchema = z.object({
  id: z.coerce
    .number({ invalid_type_error: 'Identifiant invalide.' })
    .int("L'identifiant doit être un entier.")
    .positive("L'identifiant doit être positif."),
});

export const actifQuerySchema = z
  .enum(['true', 'false', '1', '0'], {
    errorMap: () => ({ message: "Le paramètre actif doit être 'true' ou 'false'." }),
  })
  .transform((v) => v === 'true' || v === '1')
  .optional();

export const actifBodySchema = z.object({
  actif: z.boolean({ required_error: 'Le champ actif est requis.', invalid_type_error: 'Le champ actif doit être vrai ou faux.' }),
});
