import { z } from 'zod';
import { formatMoney } from '../lib/format';

export const MODE_PAIEMENT_LABELS = {
  especes: 'Espèces',
  carte: 'Carte',
  cheque: 'Chèque',
  virement: 'Virement',
  mutuelle: 'Mutuelle',
};

// Encaisser form schema parametré par le reste à payer (validation > 0 et <= reste).
export function encaisserSchema(resteAPayer) {
  const reste = Number(resteAPayer ?? 0);
  return z.object({
    montant: z.preprocess(
      (v) => {
        if (typeof v === 'string') {
          const cleaned = v.trim().replace(/\s/g, '').replace(',', '.');
          return cleaned === '' ? undefined : Number(cleaned);
        }
        return v;
      },
      z
        .number({ invalid_type_error: 'Le montant doit être un nombre.' })
        .refine((v) => v > 0, 'Le montant doit être supérieur à 0.')
        .refine(
          (v) => v <= reste,
          `Le montant dépasse le reste à payer (${formatMoney(reste)}).`
        )
        .transform((v) => Math.round(v * 100) / 100)
    ),
    mode_paiement: z.enum(['especes', 'carte', 'cheque', 'virement', 'mutuelle'], {
      errorMap: () => ({ message: 'Veuillez choisir un mode de paiement.' }),
    }),
    reference: z.string().trim().max(100, 'La référence est trop longue.').optional().or(z.literal('')),
  });
}

export function statutCalculePourMontant(montant, resteAPayer) {
  const m = Number(montant);
  if (!Number.isFinite(m) || m <= 0) return null;
  return m >= Number(resteAPayer) ? 'paye' : 'partiel';
}
