// Salutation d'ouverture, calculée à partir de l'heure locale du navigateur.
// « Bonne nuit » / « Bonne soirée » sont des formules de séparation, pas des
// salutations : elles ne sont volontairement pas utilisées ici.
export function getGreeting(date = new Date()) {
  const hour = date.getHours();
  if (hour >= 5 && hour < 12) return 'Bonjour';
  if (hour >= 12 && hour < 18) return 'Bon après-midi';
  return 'Bonsoir';
}
