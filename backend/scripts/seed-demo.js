// Demo data generator (development only).
// Usage: npm run seed:demo   (after: npm run db:init && npm run seed)
//
// Idempotent: if demo doctors already exist, the script skips insertion
// and only prints the summary. Refuses to run in production.
// Everything is inserted in ONE transaction respecting the real rules:
// bcrypt passwords, horaires_medecin slots, no overlapping rendez_vous,
// one consultation per 'termine' RDV, unique ordonnance numeros
// (ORD-YYYY-NNNNNN from the inserted id), payments never exceeding tarif.
import bcrypt from 'bcrypt';
import { pool } from '../src/config/db.js';
import { env } from '../src/config/env.js';
import { formatDateOnly } from '../src/services/patient.service.js';
import {
  todayLocalString,
  nowLocalString,
  weekdayFrFromDateOnly,
  addDaysToDateOnly,
  timeToMinutes,
  minutesToTime,
} from '../src/utils/datetime.js';

if (env.nodeEnv === 'production') {
  console.error('REFUSED: seed:demo is a development fixture and must not run in production.');
  process.exit(1);
}

const PASSWORD = 'Test1234!';
const DEMO_DOCTOR_EMAILS = [
  'dr.yasmine@clinique.ma',
  'dr.karim@clinique.ma',
  'dr.salma@clinique.ma',
  'dr.omar@clinique.ma',
];
const SPECIALITE_DESCRIPTIONS = {
  'Pédiatrie': "Santé du nourrisson, de l’enfant et de l’adolescent : croissance, vaccinations et suivi.",
  'Dermatologie': 'Peau, cheveux, ongles et muqueuses : diagnostic et traitement.',
  'Gynécologie': 'Santé de la femme, suivi de grossesse et prévention gynécologique.',
  'Dentisterie': 'Soins dentaires, prévention bucco-dentaire et traitements restaurateurs.',
};

// --- Deterministic RNG (mulberry32) so the demo is reproducible ----------
function mulberry32(seed) {
  return function () {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rng = mulberry32(20261215);
const randInt = (min, max) => min + Math.floor(rng() * (max - min + 1));
const pick = (arr) => arr[Math.floor(rng() * arr.length)];
const chance = (p) => rng() < p;
function weightedPick(items, weightOf) {
  const total = items.reduce((acc, it) => acc + weightOf(it), 0);
  let r = rng() * total;
  for (const it of items) {
    r -= weightOf(it);
    if (r <= 0) return it;
  }
  return items[items.length - 1];
}
const pad2 = (n) => String(n).padStart(2, '0');
function addMinutesToWall(wall, minutes) {
  const [datePart, timePart] = wall.split(' ');
  const [y, mo, d] = datePart.split('-').map(Number);
  const [h, mi, s = 0] = timePart.split(':').map(Number);
  const base = new Date(Date.UTC(y, mo - 1, d, h, mi, s));
  base.setTime(base.getTime() + minutes * 60000);
  const date = `${base.getUTCFullYear()}-${pad2(base.getUTCMonth() + 1)}-${pad2(base.getUTCDate())}`;
  const time = `${pad2(base.getUTCHours())}:${pad2(base.getUTCMinutes())}`;
  return `${date} ${time}:${pad2(base.getUTCSeconds())}`;
}
function randomDateBetween(startDate, endDate) {
  const start = new Date(`${startDate}T12:00:00Z`).getTime();
  const end = new Date(`${endDate}T12:00:00Z`).getTime();
  const t = start + Math.floor(rng() * (end - start + 1));
  const d = new Date(t);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}
function ageOn(dateOnly, atDateOnly) {
  const [y, m, d] = dateOnly.split('-').map(Number);
  const [ty, tm, td] = atDateOnly.split('-').map(Number);
  let age = ty - y;
  if (tm < m || (tm === m && td < d)) age -= 1;
  return age;
}
const round2 = (v) => Math.round(v * 100) / 100;

// Dates for the seeded login history (wall clock, 'YYYY-MM-DD HH:MM:SS').
function dateAgoDays(days) {
  const d = new Date(Date.now() - days * 86400000);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:00`;
}

function dateMonthsAgo(months) {
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  d.setDate(1);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} 08:00:00`;
}

// --- Demo doctors -----------------------------------------------------------
const DEMO_DOCTORS = [
  {
    nom: 'El Fassi', prenom: 'Yasmine', email: 'dr.yasmine@clinique.ma', telephone: '0662348917',
    specialite: 'Pédiatrie', numero_ordre: 'MA-PED-101', tarif: 250,
    bio: 'Pédiatre, suivi des enfants de la naissance à l’adolescence, vaccination.',
    weight: 1.1,
    horaires: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi'].flatMap((jour) => [
      { jour, debut: '09:00', fin: '12:00' },
      { jour, debut: '14:00', fin: '17:00' },
    ]),
  },
  {
    nom: 'Mansouri', prenom: 'Karim', email: 'dr.karim@clinique.ma', telephone: '0771593468',
    specialite: 'Dermatologie', numero_ordre: 'MA-DER-102', tarif: 350,
    bio: 'Dermatologue, maladies de la peau, acné, eczéma et dépistage cutané.',
    weight: 0.8,
    horaires: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'].map((jour) => ({ jour, debut: '09:00', fin: '12:00' })),
  },
  {
    nom: 'Benjelloun', prenom: 'Salma', email: 'dr.salma@clinique.ma', telephone: '0668471205',
    specialite: 'Gynécologie', numero_ordre: 'MA-GYN-103', tarif: 400,
    bio: 'Gynécologue-obstétricienne, suivi de grossesse et santé de la femme.',
    weight: 1.0,
    horaires: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi'].flatMap((jour) => [
      { jour, debut: '09:00', fin: '12:00' },
      { jour, debut: '14:00', fin: '17:00' },
    ]),
  },
  {
    nom: 'Chraïbi', prenom: 'Omar', email: 'dr.omar@clinique.ma', telephone: '0776429135',
    specialite: 'Dentisterie', numero_ordre: 'MA-DNT-104', tarif: 300,
    bio: 'Chirurgien-dentiste, soins conservateurs, détartrage et prothèses.',
    weight: 0.75,
    horaires: ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'].map((jour) => ({ jour, debut: '09:00', fin: '12:00' })),
  },
];

// --- Moroccan names -----------------------------------------------------------
const PRENOMS = [
  ['Yasmine', 'femme'], ['Salma', 'femme'], ['Sara', 'femme'], ['Fatima', 'femme'],
  ['Khadija', 'femme'], ['Maryam', 'femme'], ['Nadia', 'femme'], ['Hana', 'femme'],
  ['Imane', 'femme'], ['Chaimae', 'femme'], ['Nisrine', 'femme'], ['Ouidad', 'femme'],
  ['Youssef', 'homme'], ['Omar', 'homme'], ['Karim', 'homme'], ['Mehdi', 'homme'],
  ['Amine', 'homme'], ['Hamza', 'homme'], ['Ilyas', 'homme'], ['Adam', 'homme'],
  ['Riad', 'homme'], ['Samir', 'homme'], ['Nabil', 'homme'], ['Hassan', 'homme'],
];
const NOMS = [
  'Alaoui', 'Benali', 'El Amrani', 'Mansouri', 'Chraïbi', 'Benjelloun', 'El Fassi',
  'Idrissi', 'Bennani', 'Haddad', 'Ouazzani', 'Slaoui', 'Benomar', 'Tahiri', 'Mernissi',
  'Kabbaj', 'Berrada', 'Serghini', 'Amrani', 'Zniber', 'Farouk', 'Rami', 'Squalli', 'Bassiri',
];
const VILLES = ['Casablanca', 'Rabat', 'Marrakech', 'Fès', 'Tanger'];
const GROUPES = ['O+', 'O+', 'O+', 'A+', 'A+', 'B+', 'AB+', 'O-', 'A-', 'B-'];
const ALLERGIES_POOL = ['Pénicilline', 'Arachides', 'Fruits de mer', 'Acariens', 'Latex', 'Pollen', 'Sulfamides'];
const ANTECEDENTS_POOL = [
  'Hypertension artérielle', 'Diabète type 1', 'Asthme léger',
  'Chirurgie appendicectomie (2018)', 'Allergie saisonnière', 'Thyroïdectomie partielle',
];
const MUTUELLES = [
  ['CNSS', 30], ['CNOPS', 25], ['AXA', 10], ['Saham', 10], [null, 25],
];

// --- Medical cases by specialty (symptomes / diagnostic / traitement / lines) -
function ligne(medicament, dosage, frequence, duree, instructions) {
  return { medicament, dosage, frequence, duree, instructions };
}
const CASES = {
  'Médecine générale': [
    { motif: 'État grippal', symptomes: 'Fièvre, courbatures et fatigue depuis 2 jours', diagnostic: 'Rhinopharyngite virale', traitement: 'Paracétamol, hydratation et repos', notes: 'Réévaluer si fièvre persistante après 3 jours.', medicaments: [ligne('Paracétamol 1g', '1 comprimé', '3 fois par jour', '3 jours', 'En cas de fièvre ou douleur'), ligne('Vitamine C 500mg', '1 comprimé', '1 fois par jour', '7 jours', 'Le matin')] },
    { motif: 'Suivi tension', symptomes: 'Aucun symptôme, contrôle de routine', diagnostic: 'Hypertension artérielle équilibrée', traitement: 'Poursuite du traitement habituel, régime pauvre en sel', notes: 'Bonne observance rapportée.', medicaments: [ligne('Amlodipine 5mg', '1 comprimé', '1 fois par jour', 'Continu', 'À prendre le matin')] },
    { motif: 'Douleurs abdominales', symptomes: 'Diarrhée, nausées et crampes abdominales', diagnostic: 'Gastro-entérite aiguë', traitement: 'Réhydratation orale et régime léger', notes: 'Surchlorer la réhydratation en cas de vomissements.', medicaments: [ligne('Sels de réhydratation orale', '1 sachet', 'Après chaque selle', '2 jours', 'À diluer dans 200 ml d\'eau'), ligne('Domperidone 10mg', '1 comprimé', '3 fois par jour', '3 jours', 'Avant les repas')] },
    { motif: 'Mal de dos', symptomes: 'Lombalgie mécanique depuis une semaine', diagnostic: 'Lombalgie commune', traitement: 'Antalgiques, repos relatif et kinésithérapie', notes: 'Éviter les charges lourdes.', medicaments: [ligne('Ibuprofène 400mg', '1 comprimé', '3 fois par jour', '5 jours', 'Pendant les repas')] },
    { motif: 'Contrôle diabète', symptomes: 'Fatigue, soif inhabituelle', diagnostic: 'Diabète de type 2, contrôle trimestriel', traitement: 'Éducation diététique et poursuite du traitement', notes: 'HbA1c à refaire dans 3 mois.', medicaments: [ligne('Metformine 1000mg', '1 comprimé', '2 fois par jour', 'Continu', 'Pendant les repas')] },
  ],
  Cardiologie: [
    { motif: 'Palpitations', symptomes: 'Palpitations intermittentes et essoufflement léger', diagnostic: 'Trouble du rythme à explorer', traitement: 'ECG et bilan biologique', notes: 'Holter ECG prescrit.', medicaments: [ligne('Bisoprolol 2,5mg', '1 comprimé', '1 fois par jour', 'Continu', 'Le matin')] },
    { motif: 'Douleur thoracique', symptomes: 'Douleur thoracique atypique à l\'effort', diagnostic: 'Douleur thoracique non cardiogénique probable', traitement: 'Test d\'effort programmé', notes: 'Surveillance des facteurs de risque.', medicaments: [ligne('Aspirine 100mg', '1 comprimé', '1 fois par jour', 'Continu', 'Après le repas')] },
    { motif: 'Suivi insuffisance cardiaque', symptomes: 'Œdèmes des membres inférieurs, dyspnée d\'effort', diagnostic: 'Insuffisance cardiaque stable', traitement: 'Ajustement des diurétiques et régime désodé', notes: 'Poids à surveiller chaque semaine.', medicaments: [ligne('Furosémide 40mg', '1 comprimé', '1 fois par jour', 'Continu', 'Le matin'), ligne('Ramipril 2,5mg', '1 comprimé', '1 fois par jour', 'Continu', 'Le soir')] },
    { motif: 'Bilan cardiovasculaire', symptomes: 'Aucun symptôme', diagnostic: 'Facteurs de risque cardiovasculaire modérés', traitement: 'Mesures hygiéno-diététiques', notes: 'Lipides à contrôler à jeun.', medicaments: [ligne('Oméprazole 20mg', '1 gélule', '1 fois par jour', '7 jours', 'À jeun le matin')] },
  ],
  'Pédiatrie': [
    { motif: 'Fièvre enfant', symptomes: 'Fièvre à 39°C, nez qui coule, toux légère', diagnostic: 'Rhinopharyngite de l\'enfant', traitement: 'Paracétamol adapté au poids et sérum physiologique', notes: 'Consulter si la fièvre persiste plus de 3 jours.', medicaments: [ligne('Paracétamol sirop 250mg/5ml', 'Selon le poids', '3 fois par jour', '3 jours', 'Respecter la dose selon le poids')] },
    { motif: 'Otite', symptomes: 'Douleur à l\'oreille droite, fièvre modérée', diagnostic: 'Otite moyenne aiguë droite', traitement: 'Antibiotique adapté et antalgique', notes: 'Contrôle dans 5 jours.', medicaments: [ligne('Amoxicilline sirop 125mg/5ml', 'Selon le poids', '3 fois par jour', '7 jours', 'Bien agiter le flacon')] },
    { motif: 'Diarrhée enfant', symptomes: 'Diarrhées et vomissements depuis hier', diagnostic: 'Gastro-entérite aiguë de l\'enfant', traitement: 'Réhydratation orale', notes: 'Surveiller la diurèse.', medicaments: [ligne('Sels de réhydratation orale enfant', '1 sachet', 'Après chaque selle', '2 jours', 'À diluer dans 100 ml d\'eau')] },
    { motif: 'Visite de vaccination', symptomes: 'Aucun symptôme, visite de contrôle', diagnostic: 'Enfant en bonne santé, vaccinations à jour', traitement: 'Poursuite du calendrier vaccinal', notes: 'Prochaine visite dans 6 mois.', medicaments: [ligne('Vitamine D', '5 gouttes', '1 fois par jour', 'Continu', 'Le matin')] },
  ],
  Dermatologie: [
    { motif: 'Plaques rouges', symptomes: 'Plaques eczématiformes prurigineuses sur les avant-bras', diagnostic: 'Eczéma de contact', traitement: 'Dermocorticoïde local et émollients', notes: 'Éviter les produits irritants.', medicaments: [ligne('Betaméthasone crème 0,1%', 'Application fine', '2 fois par jour', '7 jours', 'Sur les zones atteintes')] },
    { motif: 'Acné', symptomes: 'Lésions inflammatoires du visage et du dos', diagnostic: 'Acné vulgaire modérée', traitement: 'Rétinoïde local le soir', notes: 'Résultats attendus après 6 semaines.', medicaments: [ligne('Adapalène gel 0,1%', 'Application fine', '1 fois par jour (soir)', '6 semaines', 'Éviter le contour des yeux')] },
    { motif: 'Urticaire', symptomes: 'Papules urticariennes migratrices avec prurit', diagnostic: 'Urticaire aiguë', traitement: 'Antihistaminique et éviction de l\'allergène suspecté', notes: 'Consulter en urgence si gonflement des lèvres.', medicaments: [ligne('Cétirizine 10mg', '1 comprimé', '1 fois par jour', '5 jours', 'Le soir')] },
    { motif: 'Mycose cutanée', symptomes: 'Lésions annulaires squameuses', diagnostic: 'Dermatophytose cutanée', traitement: 'Antifongique local', notes: 'Linge à laver à 60°C.', medicaments: [ligne('Terbinafine crème 1%', 'Application fine', '1 fois par jour', '14 jours', 'Dépasser la lésion de 2 cm')] },
  ],
  'Gynécologie': [
    { motif: 'Suivi de grossesse', symptomes: 'Grossesse de 18 semaines d\'aménorrhée, bon état général', diagnostic: 'Grossesse évolutive, premier trimestre terminé', traitement: 'Acide folique et suivi obstétrical', notes: 'Échographie morphologique programmée.', medicaments: [ligne('Acide folique 5mg', '1 comprimé', '1 fois par jour', 'Continu', 'Le matin'), ligne('Fer + vitamine B9', '1 comprimé', '1 fois par jour', 'Continu', 'À distance des repas')] },
    { motif: 'Infection urinaire', symptomes: 'Brûlures mictionnelles et pollakiurie', diagnostic: 'Infection urinaire basse', traitement: 'Antibiotique et hydratation abondante', notes: 'ECBU de contrôle si persistance.', medicaments: [ligne('Fosfomycine 3g', '1 sachet dose unique', '1 fois', '1 jour', 'Le soir au coucher, vessie vide')] },
    { motif: 'Cycles irréguliers', symptomes: 'Cycles irréguliers depuis 4 mois', diagnostic: 'Troubles du cycle à explorer', traitement: 'Bilan hormonal prescrit', notes: 'Tenir un calendrier des cycles.', medicaments: [ligne('Progestérone 200mg', '1 capsule', '2 fois par jour', '10 jours par cycle', 'Au coucher')] },
    { motif: 'Contrôle annuel', symptomes: 'Aucun symptôme', diagnostic: 'Examen gynécologique annuel normal', traitement: 'Frottis de dépistage réalisé', notes: 'Prochain contrôle dans 1 an.', medicaments: [] },
  ],
  Dentisterie: [
    { motif: 'Douleur dentaire', symptomes: 'Douleur vive à la molaire inférieure droite', diagnostic: 'Caries profonde avec pulpitis', traitement: 'Soin des caries et antalgiques', notes: 'Couronne à envisager après cicatrisation.', medicaments: [ligne('Amoxicilline 500mg', '1 gélule', '3 fois par jour', '7 jours', 'Pendant les repas'), ligne('Paracétamol 1g', '1 comprimé', '3 fois par jour', '3 jours', 'En cas de douleur')] },
    { motif: 'Gencives qui saignent', symptomes: 'Saignement gingival au brossage', diagnostic: 'Gingivite plaqueuse', traitement: 'Détartrage et conseils d\'hygiène', notes: 'Brossage 2 minutes matin et soir.', medicaments: [ligne('Bain de bouche antiseptique', '1 bouchon dilué', '2 fois par jour', '7 jours', 'Après le brossage')] },
    { motif: 'Détartrage', symptomes: 'Aucune douleur, gêne esthétique', diagnostic: 'Tartre supragingival', traitement: 'Détartrage et polissage réalisés', notes: 'Contrôle annuel recommandé.', medicaments: [] },
    { motif: 'Prothèse', symptomes: 'Gêne à la prothèse amovible supérieure', diagnostic: 'Prothèse à réajuster', traitement: 'Rebasage de la prothèse', notes: 'Rendez-vous de contrôle dans 1 semaine.', medicaments: [ligne('Gel buccal apaisant', 'Application fine', '2 fois par jour', '5 jours', 'Sur les zones irritées')] },
  ],
};

const GENERIC_CASES = CASES['Médecine générale'];
function casesForSpecialite(name) {
  return CASES[name] ?? GENERIC_CASES;
}

function buildMeasurements(patientDob, atDateOnly) {
  const age = ageOn(patientDob, atDateOnly);
  const isChild = age < 12;
  const tension = `${randInt(100, 142)}/${randInt(60, 92)}`;
  const poids = isChild ? round2(randInt(14, 42) + rng()) : round2(randInt(45, 102) + rng() * 0.9);
  const taille = isChild ? round2(randInt(85, 145) + rng() * 0.9) : round2(randInt(152, 190) + rng() * 0.9);
  const temperature = chance(0.75)
    ? round2(36.4 + rng() * 1.0)
    : round2(37.5 + rng() * 2.0);
  return { tension, poids_kg: poids, taille_cm: taille, temperature };
}

// Seeded accounts: staff (admin, secretaire, medecins) get created_at
// spread over the last 12-18 months (before any demo activity) and
// realistic last_login_at (most staff within the last days, one
// secretary 3 weeks ago, one medecin never connected). Patient
// created_at stays as seeded; about 60 percent of patient accounts
// have a login in the last 3 months, the rest never.
async function applyUserLoginHistory() {
  const [staffRows] = await pool.query(
    "SELECT id, email FROM users WHERE role IN ('admin', 'secretaire', 'medecin') ORDER BY id ASC"
  );
  for (const row of staffRows) {
    let createdMonths;
    let lastLoginAt;
    if (row.email === 'admin@clinique.ma') {
      createdMonths = 15;
      lastLoginAt = dateAgoDays(3);
    } else if (row.email === 'secretaire@clinique.ma') {
      createdMonths = 14;
      lastLoginAt = dateAgoDays(21);
    } else if (row.email === 'dr.benani@clinique.ma') {
      // One médecin never connected.
      createdMonths = 17;
      lastLoginAt = null;
    } else {
      // Most staff: within the last days.
      createdMonths = 12 + ((row.id * 7) % 7);
      lastLoginAt = dateAgoDays(1 + (row.id % 7));
    }
    await pool.query(
      'UPDATE users SET created_at = ?, last_login_at = ? WHERE id = ?',
      [dateMonthsAgo(createdMonths), lastLoginAt, row.id]
    );
  }

  // Patient accounts: ~60 percent with a login in the last 3 months.
  const [patientRows] = await pool.query(
    "SELECT id FROM users WHERE role = 'patient' ORDER BY id ASC"
  );
  for (let i = 0; i < patientRows.length; i++) {
    const hasLogin = i % 5 < 3;
    const lastLoginAt = hasLogin ? dateAgoDays(randInt(0, 85)) : null;
    await pool.query('UPDATE users SET last_login_at = ? WHERE id = ?', [lastLoginAt, patientRows[i].id]);
  }
}

async function printSummary() {
  const [counts] = await pool.query(`
    SELECT
      (SELECT COUNT(*) FROM users) AS users,
      (SELECT COUNT(*) FROM specialites) AS specialites,
      (SELECT COUNT(*) FROM medecins) AS medecins,
      (SELECT COUNT(*) FROM horaires_medecin) AS horaires,
      (SELECT COUNT(*) FROM patients) AS patients,
      (SELECT COUNT(*) FROM rendez_vous) AS rendez_vous,
      (SELECT COUNT(*) FROM consultations) AS consultations,
      (SELECT COUNT(*) FROM ordonnances) AS ordonnances,
      (SELECT COUNT(*) FROM ordonnance_lignes) AS ordonnance_lignes,
      (SELECT COUNT(*) FROM paiements) AS paiements
  `);
  const [revenus] = await pool.query(`
    SELECT DATE_FORMAT(date_paiement, '%Y-%m') AS mois, SUM(montant) AS total
    FROM paiements
    WHERE statut IN ('paye', 'partiel') AND date_paiement IS NOT NULL
    GROUP BY mois ORDER BY mois ASC
  `);
  const [statuts] = await pool.query(
    'SELECT statut, COUNT(*) AS total FROM rendez_vous GROUP BY statut ORDER BY statut'
  );
  const [unpaid] = await pool.query(`
    SELECT COALESCE(SUM(GREATEST(
      m.tarif_consultation - COALESCE((
        SELECT SUM(p.montant) FROM paiements p
        WHERE p.consultation_id = c.id AND p.statut IN ('paye', 'partiel')
      ), 0), 0)), 0) AS total_impaye
    FROM consultations c INNER JOIN medecins m ON m.id = c.medecin_id
  `);

  console.log('\n================ DEMO SEED SUMMARY ================');
  const c = counts[0];
  console.log(`users:            ${c.users}`);
  console.log(`specialites:      ${c.specialites}`);
  console.log(`medecins:         ${c.medecins}`);
  console.log(`horaires_medecin: ${c.horaires}`);
  console.log(`patients:         ${c.patients}`);
  console.log(`rendez_vous:      ${c.rendez_vous}`);
  console.log(`consultations:    ${c.consultations}`);
  console.log(`ordonnances:      ${c.ordonnances}`);
  console.log(`ordonnance_lignes:${c.ordonnance_lignes}`);
  console.log(`paiements:        ${c.paiements}`);
  console.log('\nRevenue per month (paye + partiel):');
  for (const r of revenus) console.log(`  ${r.mois}: ${Number(r.total).toFixed(2)} DH`);
  console.log('\nRendez-vous per statut:');
  for (const s of statuts) console.log(`  ${s.statut}: ${s.total}`);
  console.log(`\nUnpaid total: ${Number(unpaid[0].total_impaye).toFixed(2)} DH`);
  console.log('====================================================');
  console.log('Demo logins (password Test1234!): dr.yasmine@clinique.ma, dr.karim@,');
  console.log('dr.salma@, dr.omar@clinique.ma, patient04@test.ma .. patient33@test.ma');
}

async function main() {
  // Heal legacy demo placeholder descriptions even when demo data already
  // exists (idempotent re-run) so no "(données de démonstration)" stays.
  await pool.query(
    `UPDATE specialites
        SET description = CASE nom
          ${Object.entries(SPECIALITE_DESCRIPTIONS)
            .map(() => 'WHEN ? THEN ?')
            .join(' ')}
          ELSE description
        END
      WHERE nom IN (${Object.keys(SPECIALITE_DESCRIPTIONS).map(() => '?').join(', ')})
        AND (description IS NULL OR description LIKE '%démonstration%')`,
    [
      ...Object.entries(SPECIALITE_DESCRIPTIONS).flat(),
      ...Object.keys(SPECIALITE_DESCRIPTIONS),
    ]
  );

  // Idempotency guard: skip if demo doctors already exist.
  const placeholders = DEMO_DOCTOR_EMAILS.map(() => '?').join(', ');
  const [existingDemo] = await pool.query(
    `SELECT COUNT(*) AS total FROM users WHERE email IN (${placeholders})`,
    DEMO_DOCTOR_EMAILS
  );
  if (existingDemo[0].total > 0) {
    console.log('Demo data already present (demo doctors found) - skipping insertion (idempotent).');
    // Still refresh the login history so a re-run of seed + seed:demo
    // (without db:init) restores the spread created_at / last_login_at.
    await applyUserLoginHistory();
    await printSummary();
    return;
  }

  const [secretaireRows] = await pool.query(
    "SELECT id FROM users WHERE email = 'secretaire@clinique.ma' LIMIT 1"
  );
  if (secretaireRows.length === 0) {
    throw new Error("Secrétaire introuvable : lancez d'abord 'npm run seed'.");
  }
  const secretaireId = secretaireRows[0].id;
  const [adminRows] = await pool.query("SELECT id FROM users WHERE email = 'admin@clinique.ma' LIMIT 1");
  const adminId = adminRows[0]?.id ?? secretaireId;

  const passwordHash = await bcrypt.hash(PASSWORD, 10);
  const today = todayLocalString();

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();

    // --- 1. Specialites -----------------------------------------------------
    const specialiteIds = new Map();
    for (const nom of [...new Set(DEMO_DOCTORS.map((d) => d.specialite))]) {
      const description = SPECIALITE_DESCRIPTIONS[nom] ?? null;
      const [rows] = await connection.query('SELECT id FROM specialites WHERE nom = ? LIMIT 1', [nom]);
      if (rows.length > 0) {
        if (description) {
          await connection.query(
            'UPDATE specialites SET description = ? WHERE id = ? AND (description IS NULL OR description <> ?)',
            [description, rows[0].id, description]
          );
        }
        specialiteIds.set(nom, rows[0].id);
      } else {
        const [result] = await connection.query('INSERT INTO specialites (nom, description) VALUES (?, ?)', [
          nom,
          description,
        ]);
        specialiteIds.set(nom, result.insertId);
      }
    }

    // --- 2. Demo doctors + horaires ----------------------------------------
    for (const doctor of DEMO_DOCTORS) {
      const [userResult] = await connection.query(
        'INSERT INTO users (nom, prenom, email, password_hash, role, telephone) VALUES (?, ?, ?, ?, ?, ?)',
        [doctor.nom, doctor.prenom, doctor.email, passwordHash, 'medecin', doctor.telephone]
      );
      const [medecinResult] = await connection.query(
        'INSERT INTO medecins (user_id, specialite_id, numero_ordre, tarif_consultation, bio) VALUES (?, ?, ?, ?, ?)',
        [userResult.insertId, specialiteIds.get(doctor.specialite), doctor.numero_ordre, doctor.tarif, doctor.bio]
      );
      for (const h of doctor.horaires) {
        await connection.query(
          `INSERT INTO horaires_medecin (medecin_id, jour_semaine, heure_debut, heure_fin, duree_creneau_minutes)
           VALUES (?, ?, ?, ?, 30)
           ON DUPLICATE KEY UPDATE heure_fin = VALUES(heure_fin), duree_creneau_minutes = VALUES(duree_creneau_minutes)`,
          [medecinResult.insertId, h.jour, `${h.debut}:00`, `${h.fin}:00`]
        );
      }
    }

    // --- 3. Demo patients (40) ----------------------------------------------
    const combos = [];
    for (const [prenom, sexe] of PRENOMS) {
      for (const nom of NOMS) combos.push({ prenom, sexe, nom });
    }
    // Deterministic shuffle, take 40 unique combos.
    for (let i = combos.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [combos[i], combos[j]] = [combos[j], combos[i]];
    }
    const demoPatientsInput = combos.slice(0, 40);

    // created_at spread over the last 6 months, weighted so older months
    // have fewer new patients (believable growth). Current month gets a
    // partial-month count (5 demo + 3 seeded = 8 "nouveaux ce mois").
    const CREATION_MONTH_COUNTS = [
      [-5, 3], [-4, 5], [-3, 7], [-2, 9], [-1, 11], [0, 5],
    ];
    const creationMonthOffsets = CREATION_MONTH_COUNTS.flatMap(([offset, count]) =>
      Array.from({ length: count }, () => offset)
    );
    function assignedCreatedAtForIndex(i) {
      const offset = creationMonthOffsets[i] ?? 0;
      const now = new Date(`${today}T12:00:00`);
      const target = new Date(Date.UTC(now.getFullYear(), now.getMonth() + offset, 1, 12));
      const year = target.getUTCFullYear();
      const month = target.getUTCMonth() + 1;
      const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
      const maxDay = offset === 0 ? Number(today.slice(8, 10)) : daysInMonth;
      const day = randInt(1, maxDay);
      return `${year}-${pad2(month)}-${pad2(day)} ${pad2(randInt(8, 18))}:${pad2(randInt(0, 59))}:00`;
    }

    const usedCin = new Set();
    function makeCin() {
      let cin;
      do {
        const letters = String.fromCharCode(65 + randInt(0, 25)) + String.fromCharCode(65 + randInt(0, 25));
        cin = `${letters}${String(randInt(0, 999999)).padStart(6, '0')}`;
      } while (usedCin.has(cin));
      usedCin.add(cin);
      return cin;
    }

    const patients = []; // {id, user_id, date_naissance, hasAccount}

    // Existing seeded patients are part of the pool too.
    const [seededPatients] = await connection.query(
      "SELECT id, user_id, date_naissance, DATE_FORMAT(created_at, '%Y-%m-%d %H:%i:%s') AS created_wall FROM patients ORDER BY id ASC"
    );
    for (const p of seededPatients) {
      // Seeded patients pre-date the demo window: eligible for past RDVs;
      // their created_at is clamped below to before their first consultation.
      patients.push({ id: p.id, user_id: p.user_id, date_naissance: formatDateOnly(p.date_naissance), createdAssigned: p.created_wall, isSeeded: true });
    }

    for (let i = 0; i < demoPatientsInput.length; i++) {
      const input = demoPatientsInput[i];
      const isChild = i < 8; // first 8 are children (born 2012-2020)
      const dob = isChild
        ? randomDateBetween('2012-01-01', '2020-12-31')
        : randomDateBetween('1952-01-01', '2005-12-31');
      const phone = `${chance(0.7) ? '06' : '07'}${String(randInt(0, 99999999)).padStart(8, '0')}`;
      const cin = makeCin();
      const ville = pick(VILLES);
      const adresse = `${randInt(1, 180)} Rue ${pick(['Des Fleurs', 'Mohammed V', 'Al Massira', 'Ibn Khaldoun', 'Des Oliviers', 'Al Qods'])}, ${ville}`;
      const allergies = chance(0.35) ? pick(ALLERGIES_POOL) : 'Aucune allergie connue';
      const antecedents = chance(0.4) ? pick(ANTECEDENTS_POOL) : 'Aucun antécédent notable';
      const mutuelle = weightedPick(MUTUELLES, (m) => m[1])[0];

      const createdAt = assignedCreatedAtForIndex(i);
      const hasAccount = i < 30;
      let userId = null;
      if (hasAccount) {
        const email = `patient${String(i + 4).padStart(2, '0')}@test.ma`;
        const [userResult] = await connection.query(
          'INSERT INTO users (nom, prenom, email, password_hash, role, telephone, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [input.nom, input.prenom, email, passwordHash, 'patient', phone, createdAt]
        );
        userId = userResult.insertId;
      }

      const [patientResult] = await connection.query(
        `INSERT INTO patients
           (user_id, cin, nom, prenom, date_naissance, sexe, telephone, adresse, groupe_sanguin, allergies, antecedents, mutuelle, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          userId, cin, input.nom, input.prenom, dob, input.sexe, phone, adresse,
          pick(GROUPES), allergies, antecedents, mutuelle, createdAt,
        ]
      );
      patients.push({ id: patientResult.insertId, user_id: userId, date_naissance: dob, createdAssigned: createdAt });
    }

    // --- Doctors with their schedules (from DB) ------------------------------
    const [doctorRows] = await connection.query(
      `SELECT m.id, m.tarif_consultation, s.nom AS specialite
       FROM medecins m LEFT JOIN specialites s ON s.id = m.specialite_id`
    );
    const doctorWeights = new Map();
    const baseWeights = { 1: 1.4, 2: 1.25 }; // seeded doctors remain busiest
    for (const row of doctorRows) {
      doctorWeights.set(row.id, baseWeights[row.id] ?? 1.0);
    }
    // Apply demo weights by email lookup:
    const [demoWeightRows] = await connection.query(
      `SELECT m.id, u.email FROM medecins m INNER JOIN users u ON u.id = m.user_id WHERE u.email IN (${placeholders})`,
      DEMO_DOCTOR_EMAILS
    );
    for (const row of demoWeightRows) {
      const demo = DEMO_DOCTORS.find((d) => d.email === row.email);
      if (demo) doctorWeights.set(row.id, demo.weight);
    }

    const [horaireRows] = await connection.query(
      'SELECT medecin_id, jour_semaine, heure_debut, heure_fin, duree_creneau_minutes FROM horaires_medecin ORDER BY heure_debut ASC'
    );
    const horairesByMedecin = new Map();
    for (const h of horaireRows) {
      const list = horairesByMedecin.get(h.medecin_id) ?? [];
      list.push(h);
      horairesByMedecin.set(h.medecin_id, list);
    }

    const tarifByMedecin = new Map(doctorRows.map((r) => [r.id, Number(r.tarif_consultation)]));
    const specialiteByMedecin = new Map(doctorRows.map((r) => [r.id, r.specialite]));

    function slotsFor(medecinId, dateOnly) {
      const jour = weekdayFrFromDateOnly(dateOnly);
      const rows = (horairesByMedecin.get(medecinId) ?? []).filter((h) => h.jour_semaine === jour);
      const slots = [];
      for (const h of rows) {
        const start = timeToMinutes(String(h.heure_debut));
        const end = timeToMinutes(String(h.heure_fin));
        const duration = Number(h.duree_creneau_minutes);
        for (let t = start; t + duration <= end; t += duration) {
          slots.push(`${dateOnly} ${minutesToTime(t)}:00`);
        }
      }
      return slots;
    }

    // --- 4. Rendez-vous (~250 over 6 months + 2 weeks) -----------------------
    const monthStart = (offset) => {
      const now = new Date(`${today}T12:00:00`);
      const d = new Date(Date.UTC(now.getFullYear(), now.getMonth() + offset, 1, 12));
      return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-01`;
    };
    const periods = [
      { from: monthStart(-5), to: monthStart(-4), quota: 16 },
      { from: monthStart(-4), to: monthStart(-3), quota: 26 },
      { from: monthStart(-3), to: monthStart(-2), quota: 34 },
      { from: monthStart(-2), to: monthStart(-1), quota: 43 },
      { from: monthStart(-1), to: monthStart(0), quota: 52 },
      { from: monthStart(0), to: today, quota: 66 },
      { from: addDaysToDateOnly(today, 1), to: addDaysToDateOnly(today, 14), quota: 18 },
    ];

    const occupiedDoctor = new Set();
    const occupiedPatient = new Set();
    const rendezVousList = [];
    const nowWallDemo = nowLocalString();

    for (const period of periods) {
      let created = 0;
      let attempts = 0;
      while (created < period.quota && attempts < period.quota * 40) {
        attempts++;
        const dateOnly = randomDateBetween(period.from, period.to);
        const jour = weekdayFrFromDateOnly(dateOnly);
        const eligible = doctorRows.filter((d) =>
          (horairesByMedecin.get(d.id) ?? []).some((h) => h.jour_semaine === jour)
        );
        if (eligible.length === 0) continue;

        const doctor = weightedPick(eligible, (d) => doctorWeights.get(d.id) ?? 1);
        const slots = slotsFor(doctor.id, dateOnly);
        if (slots.length === 0) continue;
        const slotStart = pick(slots);
        if (occupiedDoctor.has(`${doctor.id}|${slotStart}`)) continue;

        // Pick a patient free at that slot AND already registered by then
        // (created_at <= slot) so creation always precedes first consultation.
        const eligiblePatients = patients.filter(
          (p) => p.isSeeded || !p.createdAssigned || p.createdAssigned <= slotStart
        );
        if (eligiblePatients.length === 0) continue;
        let patient = null;
        for (let tries = 0; tries < 6; tries++) {
          const candidate = pick(eligiblePatients);
          if (!occupiedPatient.has(`${candidate.id}|${slotStart}`)) {
            patient = candidate;
            break;
          }
        }
        if (!patient) continue;

        const slotEnd = addMinutesToWall(slotStart, 30);
        // A slot later today is still "future" (confirme/en_attente only).
        const isFuture = slotStart > nowWallDemo;
        let statut;
        if (isFuture) {
          statut = chance(0.55) ? 'confirme' : 'en_attente';
        } else {
          const r = rng();
          statut = r < 0.78 ? 'termine' : r < 0.9 ? 'annule' : 'absent';
        }

        let createdBy = secretaireId;
        if (statut === 'en_attente' && patient.user_id) createdBy = patient.user_id;
        else if (chance(0.1)) createdBy = adminId;

        const specialite = specialiteByMedecin.get(doctor.id);
        const casePool = casesForSpecialite(specialite);
        const motif = pick(casePool).motif;

        const [result] = await connection.query(
          'INSERT INTO rendez_vous (patient_id, medecin_id, date_debut, date_fin, motif, statut, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
          [patient.id, doctor.id, slotStart, slotEnd, motif, statut, createdBy]
        );

        occupiedDoctor.add(`${doctor.id}|${slotStart}`);
        occupiedPatient.add(`${patient.id}|${slotStart}`);
        rendezVousList.push({
          id: result.insertId,
          patient_id: patient.id,
          medecin_id: doctor.id,
          specialite,
          date_debut: slotStart,
          date_fin: slotEnd,
          statut,
        });
        created++;
      }
    }

    // --- 5. Consultations for every 'termine' RDV ----------------------------
    const consultations = [];
    const patientDobById = new Map(patients.map((p) => [p.id, p.date_naissance]));

    for (const rdv of rendezVousList.filter((r) => r.statut === 'termine')) {
      const caseData = pick(casesForSpecialite(rdv.specialite));
      const measures = buildMeasurements(patientDobById.get(rdv.patient_id) ?? '1990-01-01', rdv.date_debut.slice(0, 10));
      const consultationDate = rdv.date_fin;

      const [result] = await connection.query(
        `INSERT INTO consultations
           (rendez_vous_id, patient_id, medecin_id, date_consultation, symptomes, diagnostic, traitement, tension, poids_kg, taille_cm, temperature, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          rdv.id,
          rdv.patient_id,
          rdv.medecin_id,
          consultationDate,
          caseData.symptomes,
          caseData.diagnostic,
          caseData.traitement,
          measures.tension,
          measures.poids_kg,
          measures.taille_cm,
          measures.temperature,
          caseData.notes,
        ]
      );

      consultations.push({
        id: result.insertId,
        rendez_vous_id: rdv.id,
        patient_id: rdv.patient_id,
        medecin_id: rdv.medecin_id,
        specialite: rdv.specialite,
        date_consultation: consultationDate,
        medecinCase: caseData,
      });
    }
    consultations.sort((a, b) => a.date_consultation.localeCompare(b.date_consultation));

    // Clamp demo patients/users created_at to never be later than the
    // patient's first consultation (pull back up to 3 days before it).
    const firstConsultationByPatient = new Map();
    for (const c of consultations) {
      if (!firstConsultationByPatient.has(c.patient_id)) {
        firstConsultationByPatient.set(c.patient_id, c.date_consultation);
      }
    }
    for (const patient of patients) {
      if (!patient.createdAssigned) continue;
      const firstConsult = firstConsultationByPatient.get(patient.id);
      if (!firstConsult || patient.createdAssigned <= firstConsult) continue;
      const clamped = addMinutesToWall(firstConsult, -randInt(0, 3 * 24 * 60));
      await connection.query('UPDATE patients SET created_at = ? WHERE id = ?', [clamped, patient.id]);
      if (patient.user_id) {
        await connection.query('UPDATE users SET created_at = ? WHERE id = ?', [clamped, patient.user_id]);
      }
    }

    // --- 6. Ordonnances (~70%) ----------------------------------------------
    const GENERIC_LINES = [
      ligne('Paracétamol 500mg', '1 comprimé', '2 fois par jour', '3 jours', 'En cas de douleur'),
      ligne('Vitamine C 500mg', '1 comprimé', '1 fois par jour', '7 jours', 'Le matin'),
      ligne('Pansement gastrique', '1 sachet', '2 fois par jour', '5 jours', 'Après les repas'),
      ligne('Spray nasal isotonique', '2 pulvérisations', '3 fois par jour', '5 jours', 'Dans chaque narine'),
    ];
    for (const consultation of consultations) {
      if (!chance(0.72)) continue;
      const caseLignes = consultation.medecinCase.medicaments ?? [];
      const poolLignes = caseLignes.length > 0 ? caseLignes : GENERIC_LINES;

      const [result] = await connection.query(
        'INSERT INTO ordonnances (numero, consultation_id, date_ordonnance, remarques) VALUES (?, ?, ?, ?)',
        [
          `TMP-DEMO-${consultation.id}`,
          consultation.id,
          consultation.date_consultation,
          chance(0.35) ? null : pick(['Se présenter au contrôle dans 7 jours.', 'Repos et hydratation.', 'Revoir si les symptômes persistent.', null]),
        ]
      );
      const ordonnanceId = result.insertId;
      const year = consultation.date_consultation.slice(0, 4);
      const numero = `ORD-${year}-${String(ordonnanceId).padStart(6, '0')}`;
      await connection.query('UPDATE ordonnances SET numero = ? WHERE id = ?', [numero, ordonnanceId]);

      const shuffled = [...poolLignes].sort(() => rng() - 0.5);
      const wanted = randInt(1, 4);
      const lignes = shuffled.slice(0, Math.min(wanted, shuffled.length));
      // Pad with generic lines (not already present) up to the drawn count.
      for (const generic of GENERIC_LINES) {
        if (lignes.length >= wanted) break;
        if (!lignes.some((l) => l.medicament === generic.medicament)) lignes.push(generic);
      }

      for (const l of lignes) {
        await connection.query(
          'INSERT INTO ordonnance_lignes (ordonnance_id, medicament, dosage, frequence, duree, instructions) VALUES (?, ?, ?, ?, ?, ?)',
          [ordonnanceId, l.medicament, l.dosage ?? null, l.frequence ?? null, l.duree ?? null, l.instructions ?? null]
        );
      }
    }

    // --- 7. Paiements (~90%, latest 8 impaye) --------------------------------
    const modes = ['especes', 'carte', 'cheque', 'virement', 'mutuelle'];
    const modeWeights = [60, 25, 5, 5, 5];
    const pickMode = () => weightedPick(modes.map((m, i) => ({ m, w: modeWeights[i] })), (x) => x.w).m;

    const nowWall = nowLocalString();
    // Track paid amounts per consultation + revenue per month (by
    // date_paiement) for the growth-trend adjustment below.
    const paidByConsultation = new Map();
    const paymentsMade = [];
    for (let i = 0; i < consultations.length; i++) {
      const consultation = consultations[i];
      const tarif = tarifByMedecin.get(consultation.medecin_id) ?? 0;
      const isAmongLatest8 = i >= consultations.length - 8;

      if (isAmongLatest8) {
        await connection.query(
          'INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, reference, encaisse_par) VALUES (?, ?, ?, ?, NULL, NULL, NULL)',
          [consultation.id, tarif, 'especes', 'impaye']
        );
        continue;
      }

      if (!chance(0.9)) continue; // ~10% without any payment row

      const isFull = chance(0.75);
      const montant = isFull ? tarif : round2(tarif * (0.3 + rng() * 0.5));
      const statut = isFull ? 'paye' : 'partiel';
      const mode = pickMode();
      let datePaiement = addMinutesToWall(consultation.date_consultation, randInt(0, 2 * 24 * 60));
      if (datePaiement > nowWall) datePaiement = nowWall;
      const reference = ['carte', 'virement', 'cheque'].includes(mode)
        ? `REF-${consultation.id}-${randInt(1000, 9999)}`
        : null;

      await connection.query(
        'INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, reference, encaisse_par) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [consultation.id, montant, mode, statut, datePaiement, reference, secretaireId]
      );
      paidByConsultation.set(consultation.id, round2((paidByConsultation.get(consultation.id) ?? 0) + montant));
      paymentsMade.push({ month: datePaiement.slice(0, 7), montant });
    }

    // --- 7b. Growth trend adjustment -----------------------------------------
    // Ensure monthly revenue increases month over month (last 6 months):
    // for any dipping month, add a supplementary 'partiel' payment on a
    // consultation of that month that still has a remaining balance
    // (never exceeding its tarif, latest-8 impaye consultations excluded).
    const monthKeys = periods.slice(0, 6).map((p) => p.from.slice(0, 7));
    const revenueOfMonth = (key) =>
      round2(paymentsMade.filter((p) => p.month === key).reduce((acc, p) => acc + p.montant, 0));
    const latest8Ids = new Set(consultations.slice(-8).map((c) => c.id));

    for (let m = 1; m < monthKeys.length; m++) {
      let guard = 0;
      while (revenueOfMonth(monthKeys[m]) <= revenueOfMonth(monthKeys[m - 1]) && guard < 10) {
        guard++;
        let needed = round2(revenueOfMonth(monthKeys[m - 1]) - revenueOfMonth(monthKeys[m]) + 250);
        const candidates = consultations.filter(
          (c) =>
            c.date_consultation.startsWith(monthKeys[m]) &&
            !latest8Ids.has(c.id) &&
            (tarifByMedecin.get(c.medecin_id) ?? 0) - (paidByConsultation.get(c.id) ?? 0) > 0
        );
        if (candidates.length === 0) break;

        for (const candidate of candidates) {
          if (needed <= 0) break;
          const tarif = tarifByMedecin.get(candidate.medecin_id) ?? 0;
          const remaining = round2(tarif - (paidByConsultation.get(candidate.id) ?? 0));
          if (remaining <= 0) continue;
          const montant = round2(Math.min(needed, remaining));
          const datePaiement =
            candidate.date_consultation > nowWall ? nowWall : candidate.date_consultation;
          await connection.query(
            'INSERT INTO paiements (consultation_id, montant, mode_paiement, statut, date_paiement, reference, encaisse_par) VALUES (?, ?, ?, ?, ?, ?, ?)',
            [candidate.id, montant, 'carte', 'partiel', datePaiement, `AJUST-${candidate.id}`, secretaireId]
          );
          paidByConsultation.set(candidate.id, round2((paidByConsultation.get(candidate.id) ?? 0) + montant));
          paymentsMade.push({ month: datePaiement.slice(0, 7), montant });
          needed = round2(needed - montant);
        }
        if (candidates.length === 0) break;
      }
    }

    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }

  await applyUserLoginHistory();
  await printSummary();
}

main()
  .catch((error) => {
    console.error('seed:demo FAILED:', error.code || '', error.message);
    console.error('Check: MySQL running? Run "npm run db:init" then "npm run seed" first.');
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
