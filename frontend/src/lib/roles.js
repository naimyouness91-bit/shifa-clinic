// Role labels (French) and post-login home routes.
export const ROLE_LABELS = {
  admin: 'Administrateur',
  medecin: 'Médecin',
  secretaire: 'Secrétaire',
  patient: 'Patient',
};

export const ROLE_HOME = {
  admin: '/admin',
  medecin: '/medecin',
  secretaire: '/secretaire',
  patient: '/accueil',
};

export function roleHome(role) {
  return ROLE_HOME[role] ?? '/login';
}

export function roleLabel(role) {
  return ROLE_LABELS[role] ?? role ?? '';
}

// Display name with the "Dr" prefix for médecins (frontend only).
export function formatDisplayName(user) {
  if (!user) return '';
  const fullName = `${user.prenom ?? ''} ${user.nom ?? ''}`.trim();
  return user.role === 'medecin' && fullName ? `Dr ${fullName}` : fullName;
}
