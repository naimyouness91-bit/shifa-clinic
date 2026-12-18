import { Baby, Flower2, HeartPulse, Smile, Sparkles, Stethoscope } from 'lucide-react';

// Single source of truth for specialty icons: normalized specialty name
// (accents stripped, lowercase) -> lucide icon. Fallback: Stethoscope.
export function normalizeSpecialtyName(name = '') {
  return String(name ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim();
}

export const SPECIALTY_ICONS = {
  cardiologie: HeartPulse,
  pediatrie: Baby,
  dentisterie: Smile,
  dermatologie: Sparkles,
  gynecologie: Flower2,
  'medecine generale': Stethoscope,
};

export function specialtyIcon(nom) {
  return SPECIALTY_ICONS[normalizeSpecialtyName(nom)] ?? Stethoscope;
}
