import { z } from 'zod';

// Schémas alignés sur la validation backend (messages en français).

const emptyToUndefined = (v) => (v === '' || v === null || v === undefined ? undefined : v);

const optionalNumber = (checks, message = 'Valeur numérique invalide.') =>
  z.preprocess((v) => {
    const cleaned = emptyToUndefined(v);
    if (typeof cleaned === 'string') {
      const asNumber = Number(cleaned.replace(',', '.'));
      return Number.isNaN(asNumber) ? cleaned : asNumber;
    }
    return cleaned;
  }, z.number({ invalid_type_error: message }).pipe(checks));

const tensionSchema = z.preprocess(
  emptyToUndefined,
  z
    .string()
    .trim()
    .regex(/^\d{1,3}\/\d{1,3}$/, 'Format de tension invalide (ex. 12/8 ou 120/80).')
    .optional()
);

const examFields = {
  symptomes: z.string().trim().max(5000, 'Les symptômes sont trop longs.').optional().or(z.literal('')),
  diagnostic: z.string().trim().max(5000, 'Le diagnostic est trop long.').optional().or(z.literal('')),
  traitement: z.string().trim().max(5000, 'Le traitement est trop long.').optional().or(z.literal('')),
  tension: tensionSchema,
  poids_kg: optionalNumber(z.number().min(0, 'Le poids doit être entre 0 et 500 kg.').max(500, 'Le poids doit être entre 0 et 500 kg.'), 'Le poids doit être un nombre.').optional(),
  taille_cm: optionalNumber(z.number().min(30, 'La taille doit être entre 30 et 250 cm.').max(250, 'La taille doit être entre 30 et 250 cm.'), 'La taille doit être un nombre.').optional(),
  temperature: optionalNumber(z.number().min(30, 'La température doit être entre 30 et 45 °C.').max(45, 'La température doit être entre 30 et 45 °C.'), 'La température doit être un nombre.').optional(),
  notes: z.string().trim().max(5000, 'Les notes sont trop longues.').optional().or(z.literal('')),
};

export const ligneSchema = z.object({
  medicament: z
    .string({ required_error: 'Le médicament est requis.' })
    .trim()
    .min(1, 'Le médicament est requis.')
    .max(255, 'Le nom du médicament est trop long.'),
  dosage: z.string().trim().max(100, 'Le dosage est trop long.').optional().or(z.literal('')),
  frequence: z.string().trim().max(100, 'La fréquence est trop longue.').optional().or(z.literal('')),
  duree: z.string().trim().max(100, 'La durée est trop longue.').optional().or(z.literal('')),
  instructions: z.string().trim().max(1000, 'Les instructions sont trop longues.').optional().or(z.literal('')),
});

export const consultationFormSchema = z.object({
  ...examFields,
  ordonnanceToggle: z.boolean().optional().default(false),
  remarques: z.string().trim().max(2000, 'Les remarques sont trop longues.').optional().or(z.literal('')),
  lignes: z.array(ligneSchema).max(20, "L'ordonnance ne peut pas dépasser 20 lignes.").optional(),
}).superRefine((values, ctx) => {
  if (values.ordonnanceToggle && (!values.lignes || values.lignes.length < 1)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['lignes'],
      message: "L'ordonnance doit contenir au moins 1 ligne.",
    });
  }
});

export const updateConsultationSchema = z.object({ ...examFields });

export const medecinProfileSchema = z.object({
  bio: z.string().trim().max(2000, 'La bio est trop longue.').optional().or(z.literal('')),
  telephone: z
    .string()
    .trim()
    .regex(/^[+]?[0-9\s\-()]{8,20}$/, 'Numéro de téléphone invalide.')
    .optional()
    .or(z.literal('')),
});

const timeValue = (label) =>
  z
    .string({ required_error: `${label} est requise.` })
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "Format d'heure invalide (HH:MM).");

export const horairesFormSchema = z.object({
  jours: z.array(
    z.object({
      jour_semaine: z.string(),
      shifts: z
        .array(
          z.object({
            heure_debut: timeValue("L'heure de début"),
            heure_fin: timeValue("L'heure de fin"),
            duree_creneau_minutes: z.coerce
              .number({ invalid_type_error: 'La durée du créneau est requise.' })
              .int('La durée du créneau doit être un entier.')
              .min(10, 'La durée du créneau doit être au moins 10 minutes.')
              .max(120, 'La durée du créneau ne peut pas dépasser 120 minutes.'),
          })
        )
        .max(2, 'Deux créneaux maximum par jour.')
        .optional()
        .default([]),
    })
  ),
}).superRefine((data, ctx) => {
  data.jours.forEach((jour, di) => {
    const shifts = jour.shifts ?? [];
    shifts.forEach((shift, si) => {
      if (shift.heure_fin <= shift.heure_debut) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['jours', di, 'shifts', si, 'heure_fin'],
          message: "L'heure de fin doit être après l'heure de début.",
        });
      }
    });
    const sorted = [...shifts].sort((a, b) => a.heure_debut.localeCompare(b.heure_debut));
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].heure_debut < sorted[i - 1].heure_fin) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['jours', di, 'shifts'],
          message: `Les horaires se chevauchent le ${jour.jour_semaine}.`,
        });
      }
    }
  });
});
