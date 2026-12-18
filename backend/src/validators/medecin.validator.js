import { z } from 'zod';

const emailSchema = z
  .string({ required_error: "L'email est requis." })
  .trim()
  .toLowerCase()
  .email("Format d'email invalide.")
  .max(255, "L'email est trop long.");

const telephoneSchema = z
  .string()
  .trim()
  .regex(/^[+]?[0-9\s\-()]{8,20}$/, 'Numéro de téléphone invalide.');

const nomSchema = z
  .string({ required_error: 'Le nom est requis.' })
  .trim()
  .min(2, 'Le nom doit contenir au moins 2 caractères.')
  .max(100, 'Le nom est trop long.');

const prenomSchema = z
  .string({ required_error: 'Le prénom est requis.' })
  .trim()
  .min(2, 'Le prénom doit contenir au moins 2 caractères.')
  .max(100, 'Le prénom est trop long.');

const specialiteIdSchema = z.coerce
  .number({ invalid_type_error: "L'identifiant de la spécialité est requis." })
  .int("L'identifiant de la spécialité doit être un entier.")
  .positive("L'identifiant de la spécialité doit être positif.");

const numeroOrdreSchema = z
  .string({ required_error: "Le numéro d'ordre est requis." })
  .trim()
  .min(3, "Le numéro d'ordre est trop court.")
  .max(50, "Le numéro d'ordre est trop long.");

const tarifSchema = z
  .number({ required_error: 'Le tarif de consultation est requis.', invalid_type_error: 'Le tarif de consultation doit être un nombre.' })
  .min(0, 'Le tarif de consultation ne peut pas être négatif.')
  .max(99999999.99, 'Le tarif de consultation est trop élevé.');

export const listMedecinsQuerySchema = z.object({
  search: z.string().trim().max(100, 'La recherche est trop longue.').optional(),
  specialite_id: z.coerce
    .number()
    .int("L'identifiant de la spécialité doit être un entier.")
    .positive("L'identifiant de la spécialité doit être positif.")
    .optional(),
  // Optional pagination (backwards compatible: absent = full list).
  page: z.coerce.number().int('La page doit être un entier.').min(1, 'La page doit être au moins 1.').optional(),
  limit: z.coerce
    .number()
    .int('La limite doit être un entier.')
    .min(1, 'La limite doit être au moins 1.')
    .max(100, 'La limite ne peut pas dépasser 100.')
    .optional(),
  // Optional actif filter (admin only in practice; non-admins stay active-only).
  actif: z
    .enum(['true', 'false', '1', '0'], {
      errorMap: () => ({ message: "Le paramètre actif doit être 'true' ou 'false'." }),
    })
    .transform((v) => v === 'true' || v === '1')
    .optional(),
  // Admin-only enrichment (ignored for other roles in the service).
  include: z
    .enum(['activite'], {
      errorMap: () => ({ message: "Le paramètre include doit valoir 'activite'." }),
    })
    .optional(),
  // Server-side whitelisted sorting (Médecin, Spécialité, Tarif, Activité).
  sort: z
    .enum(['nom', 'specialite', 'tarif', 'activite'], {
      errorMap: () => ({ message: 'Paramètre de tri invalide.' }),
    })
    .optional(),
  ordre: z
    .enum(['asc', 'desc'], {
      errorMap: () => ({ message: 'Ordre de tri invalide.' }),
    })
    .optional(),
});

export const createMedecinSchema = z.object({
  nom: nomSchema,
  prenom: prenomSchema,
  email: emailSchema,
  password: z
    .string({ required_error: 'Le mot de passe est requis.' })
    .min(8, 'Le mot de passe doit contenir au moins 8 caractères.'),
  telephone: telephoneSchema.optional().nullable(),
  specialite_id: specialiteIdSchema,
  numero_ordre: numeroOrdreSchema,
  tarif_consultation: tarifSchema,
  bio: z.string().trim().max(2000, 'La bio est trop longue.').optional().nullable(),
});

export const updateMedecinSchema = z
  .object({
    nom: nomSchema.optional(),
    prenom: prenomSchema.optional(),
    email: emailSchema.optional(),
    telephone: telephoneSchema.optional().nullable(),
    specialite_id: specialiteIdSchema.optional(),
    numero_ordre: numeroOrdreSchema.optional(),
    tarif_consultation: tarifSchema.optional(),
    bio: z.string().trim().max(2000, 'La bio est trop longue.').optional().nullable(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucune donnée à modifier.');

// A medecin editing their own profile: bio + telephone ONLY.
// Any other field sent (tarif, numero_ordre, role...) is stripped.
export const updateMedecinProfileSchema = z
  .object({
    bio: z.string().trim().max(2000, 'La bio est trop longue.').optional().nullable(),
    telephone: telephoneSchema.optional().nullable(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Aucune donnée à modifier.');

// --- Horaires -------------------------------------------------------------

const JOURS = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche'];

const timeSchema = z
  .string({ required_error: "L'heure est requise." })
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "Format d'heure invalide (HH:MM).")
  .transform((v) => (v.length === 5 ? `${v}:00` : v));

export const horaireEntrySchema = z.object({
  jour_semaine: z.enum(JOURS, {
    errorMap: () => ({ message: `Le jour doit être : ${JOURS.join(', ')}.` }),
  }),
  heure_debut: timeSchema,
  heure_fin: timeSchema,
  duree_creneau_minutes: z.coerce
    .number({ invalid_type_error: 'La durée du créneau est requise.' })
    .int('La durée du créneau doit être un entier.')
    .min(10, 'La durée du créneau doit être au moins 10 minutes.')
    .max(120, 'La durée du créneau ne peut pas dépasser 120 minutes.'),
});

export const horairesSchema = z
  .object({
    horaires: z
      .array(horaireEntrySchema, { required_error: 'Les horaires sont requis.' })
      .max(21, 'Trop de créneaux horaires.'),
  })
  .superRefine((data, ctx) => {
    for (const entry of data.horaires) {
      if (entry.heure_fin <= entry.heure_debut) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Heure de fin invalide le ${entry.jour_semaine} : elle doit être après l'heure de début.`,
          path: ['horaires'],
        });
      }
    }
    // No overlapping shifts on the same day.
    const byDay = new Map();
    for (const entry of data.horaires) {
      const list = byDay.get(entry.jour_semaine) ?? [];
      list.push(entry);
      byDay.set(entry.jour_semaine, list);
    }
    for (const [jour, list] of byDay) {
      const sorted = [...list].sort((a, b) => a.heure_debut.localeCompare(b.heure_debut));
      for (let i = 1; i < sorted.length; i++) {
        if (sorted[i].heure_debut < sorted[i - 1].heure_fin) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: `Les horaires se chevauchent le ${jour}.`,
            path: ['horaires'],
          });
        }
      }
    }
  });
