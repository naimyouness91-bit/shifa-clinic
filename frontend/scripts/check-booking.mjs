// Playwright check for the patient booking flow (/patient/rendez-vous/nouveau).
//
// Requires: backend + frontend dev servers running on a seeded DEMO database
// (db:init + seed + seed:demo) and playwright-core (or playwright):
//   npm i -D playwright-core
// or set PLAYWRIGHT_CORE_PATH to an existing playwright-core entry file.
// A system Edge is used when present (EDGE_PATH/CHROME_PATH override it).
// The test creates temporary specialties via the admin API (one with two
// doctors, one without usable slots), deactivates their doctors before the
// capture matrix so screenshots show the clean 6-doctor demo, and cleans up
// afterwards (specialties deleted when the API allows it).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const API_URL = process.env.API_URL ?? 'http://localhost:3000/api';
const SHOTS_DIR = process.env.SCREENSHOTS_DIR ?? path.resolve(HERE, '..', '..', 'screenshots');

let pass = 0;
let fail = 0;
function check(name, condition, detail = '') {
  if (condition) { pass++; console.log(`[PASS] ${name} ${detail}`); }
  else { fail++; console.log(`[FAIL] ${name} ${detail}`); }
}

async function loadPlaywright() {
  const specs = ['playwright-core', 'playwright', process.env.PLAYWRIGHT_CORE_PATH].filter(Boolean);
  for (const spec of specs) {
    try {
      const url = /^[A-Za-z]:[\\/]/.test(spec) ? pathToFileURL(spec).href : spec;
      return await import(url);
    } catch { /* try next */ }
  }
  return null;
}

function browserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.EDGE_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe'),
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c));
}

const normalizeWs = (s) => String(s ?? '').replace(/\s/g, ' ').trim();

async function apiCall(method, pathname, token, body) {
  const res = await fetch(`${API_URL}${pathname}`, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  let json = null;
  try { json = await res.json(); } catch { /* empty */ }
  return { status: res.status, body: json };
}

const pw = await loadPlaywright();
if (!pw?.chromium) {
  console.error('playwright-core introuvable : lancez « npm i -D playwright-core » dans frontend/ ou définissez PLAYWRIGHT_CORE_PATH.');
  process.exit(1);
}
fs.mkdirSync(SHOTS_DIR, { recursive: true });

const consoleErrors = [];
const reservationLeaks = [];

const patientLogin = await apiCall('POST', '/auth/login', null, { email: 'patient1@test.ma', password: 'Test1234!' });
const adminLogin = await apiCall('POST', '/auth/login', null, { email: 'admin@clinique.ma', password: 'Test1234!' });
const secretaireLogin = await apiCall('POST', '/auth/login', null, { email: 'secretaire@clinique.ma', password: 'Test1234!' });
const medecinLogin = await apiCall('POST', '/auth/login', null, { email: 'dr.alami@clinique.ma', password: 'Test1234!' });
const pToken = patientLogin?.body?.data?.token;
const pUser = patientLogin?.body?.data?.user;
const aToken = adminLogin?.body?.data?.token;
if (!pToken || !aToken) {
  console.error('Connexions API impossibles (backend démarré et base seedée démo ?).');
  process.exit(1);
}

// --- API assertions -----------------------------------------------------------
const specsRes = await apiCall('GET', '/reservation/specialites', pToken);
const specs = specsRes.body?.data?.specialites ?? [];
check('API specialites lisibles', specsRes.status === 200 && specs.length >= 1, `count=${specs.length}`);
check('base démo propre: 6 spécialités', specs.length === 6, `count=${specs.length}`);
for (const [roleName, token] of [['admin', aToken], ['secretaire', secretaireLogin.body?.data?.token], ['medecin', medecinLogin.body?.data?.token]]) {
  const r1 = await apiCall('GET', '/reservation/specialites', token);
  const r2 = await apiCall('GET', '/reservation/medecins', token);
  check(`API reservation ${roleName} -> 403`, r1.status === 403 && r2.status === 403, `specs=${r1.status} meds=${r2.status}`);
}
const medsRes = await apiCall('GET', '/reservation/medecins', pToken);
const meds = medsRes.body?.data?.medecins ?? [];
check('API medecins lisibles (actifs avec horaires)', meds.length >= 1 && meds.every((m) => m.jours_travail?.length > 0), `count=${meds.length}`);
check('base démo propre: 6 médecins', meds.length === 6, `count=${meds.length}`);

// prochain_creneau_libre matches /medecins/:id/creneaux for the first doctor.
async function firstSlotViaCreneaux(medecinId, token) {
  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  for (let d = 0; d < 14; d++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + d);
    const dayStr = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    const res = await apiCall('GET', `/medecins/${medecinId}/creneaux?date=${dayStr}`, token);
    const slots = res.body?.data?.creneaux ?? [];
    if (slots.length > 0) return { dayStr, debut: slots[0].debut, date_debut: slots[0].date_debut };
  }
  return null;
}
const firstMed = meds[0];
if (firstMed) {
  const expected = await firstSlotViaCreneaux(firstMed.id, pToken);
  check(
    'API medecin prochain_creneau_libre == /creneaux',
    String(firstMed.prochain_creneau_libre) === String(expected?.date_debut ?? null),
    `api=${firstMed.prochain_creneau_libre} attendu=${expected?.date_debut}`
  );
}

const exe = browserExecutable();
const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });

async function newPage(viewport, theme, session, tag) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(
    (s) => {
      try {
        localStorage.setItem('shifa_token', s.token);
        localStorage.setItem('shifa_user', JSON.stringify(s.user));
        localStorage.setItem('shifa_theme', s.theme);
      } catch { /* about:blank */ }
    },
    { token: session.token, user: session.user, theme }
  );
  const page = await ctx.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`[${tag}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => consoleErrors.push(`[${tag}] pageerror: ${err.message}`));
  page.on('response', async (res) => {
    if (!res.url().includes('/api/reservation/')) return;
    try {
      const text = await res.text();
      for (const key of ['diagnostic', 'symptomes', 'traitement', 'notes', 'tension', 'poids_kg', 'taille_cm', 'temperature']) {
        if (text.includes(`"${key}"`)) reservationLeaks.push(`${res.url()} :: ${key}`);
      }
    } catch { /* consumed */ }
  });
  return { ctx, page };
}

const pSession = { token: pToken, user: pUser };
const suffix = String(Math.floor(Math.random() * 900000) + 100000);
let demoSpecId = null;
let noSlotSpecId = null;
let demoMedecinIds = [];

try {
  const { ctx, page } = await newPage({ width: 1920, height: 1080 }, 'light', pSession, 'booking-A');
  await page.goto(`${APP_URL}/patient/rendez-vous/nouveau`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('[role="radiogroup"] [role="radio"]', { timeout: 30000 });
  await page.waitForTimeout(500);

  const mainText1 = normalizeWs(await page.locator('main').innerText());
  check('étape 1: section Mes médecins présente', mainText1.includes('Mes médecins') && mainText1.includes('Reprendre rendez-vous'), '');
  check('étape 1: pas de carte Toutes ni de « créneaux disponibles »', !mainText1.includes('Toutes les spécialités') && !mainText1.includes('créneaux disponibles'), '');
  const parcourirLabel = normalizeWs(
    await page.getByRole('button', { name: /Parcourir tous les médecins/ }).innerText()
  );
  check('étape 1: lien « Parcourir tous les médecins (6) »', parcourirLabel === 'Parcourir tous les médecins (6)', parcourirLabel);
  const cardCount = await page.locator('[role="radio"]').count();
  check('étape 1: cartes = spécialités API', cardCount === specs.length, `ui=${cardCount} api=${specs.length}`);
  check('étape 1: aucune barre Continuer', (await page.getByRole('button', { name: 'Continuer' }).count()) === 0, '');

  // Roving focus + Enter + check icon on the focused/selected card.
  const enabledRadios = page.locator('[role="radio"]:not([disabled])');
  await enabledRadios.first().focus();
  const firstRadioId = await page.evaluate(() => document.activeElement?.id ?? '');
  await page.keyboard.press('ArrowDown');
  const keyboardState = await page.evaluate(() => {
    const el = document.activeElement;
    const firstEnabled = document.querySelector('[role="radio"]:not([disabled])');
    return {
      id: el?.id ?? '',
      tabIndex: el?.getAttribute('tabindex'),
      firstTabIndex: firstEnabled?.getAttribute('tabindex'),
      checkIcon: Boolean(el?.querySelector('svg.lucide-check')),
    };
  });
  check(
    'radiogroup: ArrowDown déplace le focus (tabindex roving) + icône coche',
    keyboardState.id !== firstRadioId && keyboardState.tabIndex === '0'
      && keyboardState.firstTabIndex === '-1' && keyboardState.checkIcon,
    JSON.stringify(keyboardState)
  );
  await page.keyboard.press('Enter');
  await page.waitForTimeout(700);
  check(
    'radiogroup: Entrée valide la carte focalisée',
    page.url().includes('specialite=') && !page.url().endsWith('/nouveau'),
    page.url()
  );
  await page.goBack();
  await page.waitForSelector('[role="radiogroup"] [role="radio"]', { timeout: 15000 });

  const firstSpec = specs.find((s) => s.prochain_creneau_libre);
  if (firstSpec) {
    const firstCard = page.locator(`#booking-spec-${firstSpec.id}`);
    const firstCardText = normalizeWs(await firstCard.innerText());
    const timePart = String(firstSpec.prochain_creneau_libre).slice(11, 16);
    check(
      'étape 1: carte 1 = nom/spécialité API + chip créneau',
      firstCardText.includes(firstSpec.nom) && firstCardText.includes('Prochain créneau') && firstCardText.includes(timePart),
      firstCardText.slice(0, 90)
    );
  }
  await page.screenshot({ path: path.join(SHOTS_DIR, 'booking-step1-1920x1080-light.png') });

  // Single-tap specialty with exactly one doctor -> straight to step 3.
  const singleSpec = specs.find((s) => s.nb_medecins === 1 && s.prochain_creneau_libre);
  check('API: spécialité à un médecin trouvée', Boolean(singleSpec), singleSpec?.nom ?? '');
  await page.locator(`#booking-spec-${singleSpec.id}`).click();
  await page.waitForSelector('section[aria-label="Choisir une date et un créneau"]', { timeout: 15000 });
  const afterTapText = normalizeWs(await page.locator('main').innerText());
  const sole = singleSpec.medecins?.[0];
  check(
    'un tap (1 médecin) -> étape 3 directe + stepper Dr',
    page.url().includes(`medecin=${sole.id}`) && afterTapText.includes(`Dr ${sole.nom}`),
    page.url()
  );
  check('étape 3: résumé médecin visible, pas de Changer (1 seul choix)', afterTapText.includes(sole.nom) && !afterTapText.includes('Changer'), '');
  check(
    'étape 3: raison « Choisissez un créneau » + Continuer désactivé',
    await page.getByText('Choisissez un créneau').isVisible().catch(() => false)
      && !(await page.getByRole('button', { name: 'Continuer' }).isEnabled().catch(() => true)),
    ''
  );
  const barMetrics = await page.evaluate(() => {
    const bar = document.querySelector('.sticky.bottom-0');
    if (!bar) return null;
    const cs = getComputedStyle(bar);
    const rect = bar.getBoundingClientRect();
    const parent = bar.parentElement?.getBoundingClientRect();
    return {
      position: cs.position,
      aligned: parent ? Math.abs(rect.left - parent.left) < 2 && Math.abs(rect.width - parent.width) < 2 : false,
      heights: [...bar.querySelectorAll('button')].map((b) => Math.round(b.getBoundingClientRect().height)),
    };
  });
  check(
    'barre inférieure sticky, alignée au contenu, cibles >= 44px',
    Boolean(barMetrics) && barMetrics.position === 'sticky' && barMetrics.aligned
      && barMetrics.heights.length > 0 && barMetrics.heights.every((h) => h >= 44),
    JSON.stringify(barMetrics)
  );

  // Back goes to step 1; Forward restores step 3.
  await page.goBack();
  await page.waitForSelector('[role="radiogroup"] [role="radio"]', { timeout: 15000 }).catch(() => {});
  const backText = normalizeWs(await page.locator('main').innerText().catch(() => ''));
  check('retour navigateur -> étape 1', backText.includes('Choisir une spécialité'), page.url());
  await page.goForward();
  await page.waitForSelector('section[aria-label="Choisir une date et un créneau"]', { timeout: 15000 }).catch(() => {});
  const fwdText = normalizeWs(await page.locator('main').innerText().catch(() => ''));
  check('avant navigateur -> étape 3 restaurée', fwdText.includes(sole.nom), page.url());

  // Refresh restores step 3.
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.waitForSelector('section[aria-label="Choisir une date et un créneau"]', { timeout: 30000 }).catch(() => {});
  const refreshText = normalizeWs(await page.locator('main').innerText().catch(() => ''));
  check('refresh -> étape 3 restaurée', refreshText.includes(sole.nom), page.url());
  await page.screenshot({ path: path.join(SHOTS_DIR, 'booking-step3-1920x1080-light.png') });
  await ctx.close();

  // --- Two-doctor specialty created via admin API -----------------------------
  const specCreate = await apiCall('POST', '/specialites', aToken, { nom: `Cardiologie démo ${suffix}`, description: 'Spécialité de test (check booking).' });
  demoSpecId = specCreate.body?.data?.specialite?.id ?? null;
  check('fixture: spécialité créée via API admin', Boolean(demoSpecId), `status=${specCreate.status} id=${demoSpecId}`);
  const horaires = ['lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi'].map((jour) => ({
    jour_semaine: jour, heure_debut: '09:00', heure_fin: '12:00', duree_creneau_minutes: 30,
  }));
  for (const [label, prenom] of [['Un', 'Alice'], ['Deux', 'Bruno']]) {
    const created = await apiCall('POST', '/medecins', aToken, {
      nom: `Testdeux${label}`, prenom, email: `demo.booking.${label.toLowerCase()}${suffix}@clinique.ma`,
      password: 'Test1234!', telephone: '0600000000', specialite_id: demoSpecId,
      numero_ordre: `ORD-DEMO-${suffix}-${label}`, tarif_consultation: 310, bio: 'Médecin de test du parcours réservation.',
    });
    const mid = created.body?.data?.medecin?.id;
    if (mid) demoMedecinIds.push(mid);
    await apiCall('PUT', `/medecins/${mid}/horaires`, aToken, { horaires });
  }
  check('fixture: 2 médecins créés avec horaires', demoMedecinIds.length === 2, demoMedecinIds.join(','));

  // A specialty whose only doctor has no usable slot in the next 14 days:
  // must appear as a disabled card ("aucun créneau"), never selectable.
  const noSlotSpec = await apiCall('POST', '/specialites', aToken, { nom: `Sans creneau demo ${suffix}` });
  noSlotSpecId = noSlotSpec.body?.data?.specialite?.id ?? null;
  const noSlotMed = await apiCall('POST', '/medecins', aToken, {
    nom: `Testnocreau${suffix}`, prenom: 'Nora', email: `demo.booking.noslot${suffix}@clinique.ma`,
    password: 'Test1234!', telephone: '0600000000', specialite_id: noSlotSpecId,
    numero_ordre: `ORD-DEMO-${suffix}-NOSLOT`, tarif_consultation: 300, bio: 'Médecin sans créneau générable.',
  });
  const noSlotMedecinId = noSlotMed.body?.data?.medecin?.id ?? null;
  if (noSlotMedecinId) demoMedecinIds.push(noSlotMedecinId);
  if (noSlotMedecinId) {
    await apiCall('PUT', `/medecins/${noSlotMedecinId}/horaires`, aToken, {
      horaires: [{ jour_semaine: 'lundi', heure_debut: '23:58', heure_fin: '23:59', duree_creneau_minutes: 30 }],
    });
  }
  check('fixture: spécialité sans créneau créée', Boolean(noSlotSpecId && noSlotMedecinId), `spec=${noSlotSpecId} med=${noSlotMedecinId}`);

  const flow = await newPage({ width: 1920, height: 1080 }, 'light', pSession, 'booking-flow');
  const fp = flow.page;
  await fp.goto(`${APP_URL}/patient/rendez-vous/nouveau`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await fp.waitForSelector(`#booking-spec-${demoSpecId}`, { timeout: 30000 });
  if (noSlotSpecId) {
    const noSlotCard = fp.locator(`#booking-spec-${noSlotSpecId}`);
    await noSlotCard.waitFor({ timeout: 30000 });
    const noSlotLabel = await noSlotCard.getAttribute('aria-label');
    check(
      'carte sans créneau: désactivée + libellé explicite',
      (await noSlotCard.isDisabled()) && /aucun créneau/i.test(noSlotLabel ?? ''),
      noSlotLabel ?? ''
    );
  }
  await fp.locator(`#booking-spec-${demoSpecId}`).click();
  await fp.waitForSelector('section[aria-label="Choisir un médecin"]', { timeout: 15000 });
  await fp.getByText('TestdeuxUn').first().waitFor({ timeout: 30000 });
  await fp.waitForTimeout(300);
  const step2Text = normalizeWs(await fp.locator('main').innerText());
  check(
    'spécialité à 2 médecins -> étape 2 avec les deux',
    step2Text.includes(`TestdeuxUn`) && step2Text.includes(`TestdeuxDeux`) && step2Text.includes(`Cardiologie démo ${suffix}`),
    ''
  );
  check('étape 2: aucune barre Continuer', (await fp.getByRole('button', { name: 'Continuer' }).count()) === 0, '');
  await fp.screenshot({ path: path.join(SHOTS_DIR, 'booking-step2-1920x1080-light.png') });

  // "Parcourir tous les médecins" opens the searchable step-2 list.
  const browse = await newPage({ width: 1920, height: 1080 }, 'light', pSession, 'booking-browse');
  await browse.page.goto(`${APP_URL}/patient/rendez-vous/nouveau`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await browse.page.getByRole('button', { name: /Parcourir tous les médecins/ }).click();
  await browse.page.waitForSelector('#booking-search', { timeout: 15000 });
  const searchPlaceholder = await browse.page.locator('#booking-search').getAttribute('placeholder');
  check('étape 2 (tous): champ de recherche', searchPlaceholder === 'Rechercher un médecin ou une spécialité', String(searchPlaceholder));
  await browse.page.locator('#booking-search').fill('Alami');
  await browse.page.waitForTimeout(900);
  const browseText = normalizeWs(await browse.page.locator('main').innerText());
  check('étape 2 (tous): recherche filtre les médecins', browseText.includes('Alami') && !browseText.includes('TestdeuxUn'), browseText.slice(0, 90));
  await browse.ctx.close();

  // Forged inactive medecin id -> safe fallback to step 1.
  const forgedId = demoMedecinIds[1];
  await apiCall('PATCH', `/medecins/${forgedId}/actif`, aToken, { actif: false });
  await fp.goto(`${APP_URL}/patient/rendez-vous/nouveau?medecin=${forgedId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await fp.waitForTimeout(1800);
  const forgedText = normalizeWs(await fp.locator('main').innerText().catch(() => ''));
  check('medecin inactif forgé -> étape 1 + message', forgedText.includes('Médecin introuvable') && forgedText.includes('Choisir une spécialité'), forgedText.slice(0, 120));
  await apiCall('PATCH', `/medecins/${forgedId}/actif`, aToken, { actif: true });

  // End-to-end completion on a real one-doctor specialty.
  await fp.goto(`${APP_URL}/patient/rendez-vous/nouveau?specialite=${singleSpec.id}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await fp.waitForSelector('section[aria-label="Choisir une date et un créneau"]', { timeout: 30000 });
  const dayButtons = fp.locator('div[role="group"][aria-label="Jours disponibles"] button:not([disabled])');
  await dayButtons.first().waitFor({ timeout: 30000 });
  await dayButtons.first().click();
  const slotButtons = fp.locator('section[aria-label="Choisir une date et un créneau"] button[aria-pressed]').filter({ hasText: /^\d{2}:\d{2}/ });
  await slotButtons.first().waitFor({ timeout: 30000 });
  await slotButtons.first().click();
  await fp.waitForTimeout(300);
  const continuer = fp.getByRole('button', { name: 'Continuer' });
  check('étape 3: Continuer actif après choix créneau', await continuer.isEnabled().catch(() => false), '');
  await continuer.click();
  await fp.waitForSelector('#booking-page-motif', { timeout: 15000 });
  await fp.screenshot({ path: path.join(SHOTS_DIR, 'booking-step4-1920x1080-light.png') });
  await fp.locator('#booking-page-motif').fill('Contrôle démo booking');
  await fp.getByRole('button', { name: 'Confirmer le rendez-vous' }).click();
  await fp.getByRole('heading', { name: 'Rendez-vous enregistré' }).waitFor({ timeout: 30000 });
  check('booking complet: confirmation affichée', true, fp.url());
  const downloadPromise = fp.waitForEvent('download', { timeout: 15000 });
  await fp.getByRole('button', { name: 'Ajouter au calendrier' }).click();
  const download = await downloadPromise.catch(() => null);
  check('booking complet: .ics téléchargé', Boolean(download) && String(download.suggestedFilename()).endsWith('.ics'), download?.suggestedFilename() ?? 'aucun');
  await flow.ctx.close();

  // Screenshots must show the real 6-doctor demo state, not the temporary
  // fixture specialties: deactivate them before the capture matrix.
  for (const mid of demoMedecinIds) {
    await apiCall('PATCH', `/medecins/${mid}/actif`, aToken, { actif: false });
  }

  // --- Step captures matrix (clean demo state) ------------------------------
  const alamiSlot = await firstSlotViaCreneaux(meds[0].id, pToken);
  const stepUrls = {
    1: '/patient/rendez-vous/nouveau',
    // Step 2 without a specialty is reached through "Parcourir tous les
    // médecins"; with one doctor per specialty it has no URL signature.
    2: '/patient/rendez-vous/nouveau',
    3: `/patient/rendez-vous/nouveau?specialite=${meds[0].specialite?.id ?? ''}&medecin=${meds[0].id}&date=${alamiSlot?.dayStr ?? ''}`,
    4: `/patient/rendez-vous/nouveau?specialite=${meds[0].specialite?.id ?? ''}&medecin=${meds[0].id}&date=${alamiSlot?.dayStr ?? ''}&heure=${alamiSlot?.debut ?? ''}`,
  };
  const stepMarkers = {
    1: '[role="radiogroup"]',
    2: 'section[aria-label="Choisir un médecin"]',
    3: 'section[aria-label="Choisir une date et un créneau"]',
    4: '#booking-page-motif',
  };
  const viewports = [
    { width: 3840, height: 2160 },
    { width: 1920, height: 1080 },
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ];
  // One SPA page for the whole matrix: navigate via history.pushState +
  // popstate (React Router) instead of full reloads, and resize/toggle the
  // theme in place. React Query keeps its cache, so the matrix does not
  // hammer the 300 req/15min API limiter.
  const shot = await newPage({ width: 1920, height: 1080 }, 'light', pSession, 'shot-matrix');
  const sp = shot.page;
  await sp.goto(`${APP_URL}${stepUrls[1]}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await sp.waitForSelector(stepMarkers[1], { timeout: 30000 });
  const matrixBrowseLabel = normalizeWs(
    await sp.getByRole('button', { name: /Parcourir tous les médecins/ }).innerText()
  );
  check('captures: étape 1 affiche « Parcourir tous les médecins (6) »', matrixBrowseLabel === 'Parcourir tous les médecins (6)', matrixBrowseLabel);
  let shots = 0;
  for (const theme of ['light', 'dark']) {
    const isDark = await sp.evaluate(() => document.documentElement.classList.contains('dark'));
    if (isDark !== (theme === 'dark')) {
      await sp.getByRole('button', { name: theme === 'dark' ? 'Passer en mode sombre' : 'Passer en mode clair' }).click();
      await sp.waitForTimeout(250);
    }
    for (const viewport of viewports) {
      await sp.setViewportSize(viewport);
      await sp.waitForTimeout(250);
      for (const stepNum of [1, 2, 3, 4]) {
        if (stepNum === 2) {
          await sp.waitForSelector(stepMarkers[1], { timeout: 30000 });
          await sp.getByRole('button', { name: /Parcourir tous les médecins/ }).click();
          await sp.waitForSelector('#booking-search', { timeout: 30000 });
        } else {
          await sp.evaluate((url) => {
            window.history.pushState({}, '', url);
            window.dispatchEvent(new PopStateEvent('popstate'));
          }, stepUrls[stepNum]);
        }
        await sp.waitForSelector(stepMarkers[stepNum], { timeout: 30000 }).catch(() => {});
        await sp.waitForTimeout(350);
        const overflow = await sp.evaluate(() => ({
          doc: document.documentElement.scrollWidth,
          win: window.innerWidth,
        }));
        check(
          `pas de débordement horizontal ${viewport.width}x${viewport.height} ${theme} étape ${stepNum}`,
          overflow.doc <= overflow.win + 1,
          `doc=${overflow.doc} win=${overflow.win}`
        );
        await sp.screenshot({ path: path.join(SHOTS_DIR, `booking-step${stepNum}-${viewport.width}x${viewport.height}-${theme}.png`) });
        shots++;
      }
    }
  }
  await shot.ctx.close();
  check('captures steps 1-4 (4 résolutions, clair+foncé)', shots === 32, `${shots} fichiers booking-step*.png`);

  // Cleanup fixture: deactivate doctors, try to delete the specialties.
  for (const mid of demoMedecinIds) {
    await apiCall('PATCH', `/medecins/${mid}/actif`, aToken, { actif: false });
  }
  for (const sid of [demoSpecId, noSlotSpecId].filter(Boolean)) {
    const del = await apiCall('DELETE', `/specialites/${sid}`, aToken);
    console.log(`[INFO] cleanup specialty ${sid} DELETE -> ${del.status} (409 possible si des médecins y restent liés)`);
  }
} catch (error) {
  fail++;
  console.log(`[FAIL] exception: ${error.message}`);
} finally {
  await browser.close();
}

// --- Sidebar: exactly one active item per role ---------------------------------
try {
  const sidebarCases = [
    { role: 'admin', session: { token: aToken, user: adminLogin.body.data.user }, path: '/admin/medecins/1', expected: 'Médecins' },
    { role: 'secretaire', session: { token: secretaireLogin.body.data.token, user: secretaireLogin.body.data.user }, path: '/patients/1', expected: 'Patients' },
    { role: 'medecin', session: { token: medecinLogin.body.data.token, user: medecinLogin.body.data.user }, path: '/medecin/consultations/nouvelle', expected: 'Consultations' },
    { role: 'patient', session: pSession, path: '/patient/rendez-vous/nouveau', expected: 'Prendre rendez-vous' },
  ];
  const browser2 = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });
  for (const c of sidebarCases) {
    const ctx = await browser2.newContext({ viewport: { width: 1920, height: 1080 } });
    await ctx.addInitScript(
      (s) => { try { localStorage.setItem('shifa_token', s.token); localStorage.setItem('shifa_user', JSON.stringify(s.user)); } catch {} },
      c.session
    );
    const pg = await ctx.newPage();
    pg.on('console', (msg) => { if (msg.type() === 'error') consoleErrors.push(`[sidebar-${c.role}] ${msg.text()}`); });
    pg.on('pageerror', (err) => consoleErrors.push(`[sidebar-${c.role}] pageerror: ${err.message}`));
    await pg.goto(`${APP_URL}${c.path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await pg.waitForTimeout(1500);
    const actives = await pg.evaluate(() => [...document.querySelectorAll('aside nav a[aria-current="page"]')].map((a) => a.textContent.trim()));
    check(
      `sidebar ${c.role} sur ${c.path}: un seul actif (${c.expected})`,
      actives.length === 1 && actives[0].includes(c.expected),
      `actifs=${JSON.stringify(actives)}`
    );
    await ctx.close();
  }
  await browser2.close();
} catch (error) {
  fail++;
  console.log(`[FAIL] sidebar exception: ${error.message}`);
}

// --- Contrast script (extended above with booking selected-card states) -------
const contrastRun = spawnSync(process.execPath, ['scripts/check-contrast.mjs'], {
  cwd: path.resolve(HERE, '..'),
  encoding: 'utf8',
  timeout: 300000,
  env: process.env,
});
check('check-contrast.mjs vert (dont carte sélectionnée clair/foncé)', contrastRun.status === 0, (contrastRun.stdout || '').split('\n').filter((l) => l.includes('booking selected')).join(' | '));

check('aucun champ médical dans /api/reservation/*', reservationLeaks.length === 0, reservationLeaks.slice(0, 5).join(' | '));
check('zéro erreur console', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));

console.log(`\n=== BOOKING CHECK: PASS=${pass} FAIL=${fail} ===`);
process.exit(fail === 0 ? 0 : 1);
