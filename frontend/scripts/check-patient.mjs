// Playwright check for the patient home (/accueil) + sidebar rem scaling.
//
// Requires: backend + frontend dev servers running on a seeded DB and
// playwright-core (or playwright):
//   npm i -D playwright-core
// or set PLAYWRIGHT_CORE_PATH to an existing playwright-core entry file.
// A system Edge is used when present (EDGE_PATH/CHROME_PATH override it).
// The script runs `npm run demo:patient` itself when possible.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const API_URL = process.env.API_URL ?? 'http://localhost:3000/api';
const SHOTS_DIR = process.env.SCREENSHOTS_DIR ?? path.resolve(HERE, '..', '..', 'screenshots');
const VIEWPORTS = [
  { width: 3840, height: 2160 },
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
];
const MEDICAL_KEYS = ['diagnostic', 'symptomes', 'traitement', 'tension', 'poids_kg', 'taille_cm', 'temperature'];
const FR_MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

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

function collectKeys(obj, out = []) {
  if (Array.isArray(obj)) { obj.forEach((v) => collectKeys(v, out)); return out; }
  if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) { out.push(k); collectKeys(v, out); }
  }
  return out;
}

async function apiPost(pathname, body, token) {
  const res = await fetch(`${API_URL}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: JSON.stringify(body),
  });
  return res.json();
}
async function apiGet(pathname, token) {
  const res = await fetch(`${API_URL}${pathname}`, { headers: { Authorization: `Bearer ${token}` } });
  return res.json();
}
async function apiPatch(pathname, body, token) {
  const res = await fetch(`${API_URL}${pathname}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  return res.json();
}

const pw = await loadPlaywright();
if (!pw?.chromium) {
  console.error('playwright-core introuvable : lancez « npm i -D playwright-core » dans frontend/ ou définissez PLAYWRIGHT_CORE_PATH.');
  process.exit(1);
}

fs.mkdirSync(SHOTS_DIR, { recursive: true });

const demoRun = spawnSync(process.execPath, ['scripts/demo-patient.js'], {
  cwd: path.resolve(HERE, '..', '..', 'backend'),
  encoding: 'utf8',
  timeout: 120000,
});
if (demoRun.status !== 0) {
  console.log(`[WARN] demo:patient non appliqué (code ${demoRun.status}) : ${(demoRun.stderr || demoRun.stdout || '').trim().split('\n').pop()}`);
} else {
  console.log('[INFO] demo:patient appliqué.');
}

const consoleErrors = [];
const accueilMedicalLeaks = [];

const patient1Login = await apiPost('/auth/login', { email: 'patient1@test.ma', password: 'Test1234!' });
const adminLogin = await apiPost('/auth/login', { email: 'admin@clinique.ma', password: 'Test1234!' });
const secretaireLogin = await apiPost('/auth/login', { email: 'secretaire@clinique.ma', password: 'Test1234!' });
const medecinLogin = await apiPost('/auth/login', { email: 'dr.alami@clinique.ma', password: 'Test1234!' });
const p1Token = patient1Login?.data?.token;
const p1User = patient1Login?.data?.user;
if (!p1Token || !adminLogin?.data?.token) {
  console.error('Connexions API impossibles (backend démarré et base seedée ?).');
  process.exit(1);
}

const accueilBefore = (await apiGet('/me/accueil', p1Token))?.data;
check('API /me/accueil lisible', Boolean(accueilBefore?.solde), JSON.stringify(accueilBefore?.prochain_rdv?.id ?? null));
check('API: prochain_rdv du demo:patient présent', Boolean(accueilBefore?.prochain_rdv), accueilBefore?.prochain_rdv?.date_debut ?? '');
const accueilKeys = collectKeys(accueilBefore);
const leakedKeys = MEDICAL_KEYS.filter((k) => accueilKeys.includes(k));
check('API /me/accueil: aucune clé médicale', leakedKeys.length === 0 && !accueilKeys.includes('notes'), leakedKeys.join(','));
check('API: solde patient1 > 0 (demo:patient)', Number(accueilBefore?.solde?.nb_dossiers) > 0, `nb=${accueilBefore?.solde?.nb_dossiers} reste=${accueilBefore?.solde?.reste_total}`);

// Situation B candidate: no upcoming RDV, solde 0, has history.
let situationB = null;
for (const email of ['patient04@test.ma', 'patient13@test.ma', 'patient15@test.ma', 'patient20@test.ma', 'patient31@test.ma', 'patient16@test.ma', 'patient18@test.ma']) {
  const login = await apiPost('/auth/login', { email, password: 'Test1234!' });
  if (!login?.data?.token) continue;
  const acc = (await apiGet('/me/accueil', login.data.token))?.data;
  if (!acc?.prochain_rdv && Number(acc?.solde?.nb_dossiers) === 0 && Number(acc?.consultations_recentes?.total) > 0) {
    situationB = { email, token: login.data.token, user: login.data.user, acc };
    break;
  }
}
check('situation B trouvée (rien à venir, tout payé)', Boolean(situationB), situationB?.email ?? 'aucun candidat');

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
    if (!res.url().includes('/me/accueil')) return;
    try {
      const text = await res.text();
      for (const key of [...MEDICAL_KEYS, 'notes']) {
        if (text.includes(`"${key}"`)) accueilMedicalLeaks.push(`${res.url()} :: ${key}`);
      }
    } catch { /* consumed */ }
  });
  return { ctx, page };
}

const p1Session = { token: p1Token, user: p1User };

async function gotoAccueil(page) {
  await page.goto(`${APP_URL}/accueil`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByText('Mon suivi', { exact: true }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(400);
}

try {
  // --- Situation A assertions at 1920 light ---------------------------------
  const { ctx, page } = await newPage({ width: 1920, height: 1080 }, 'light', p1Session, 'patient1-A');
  await gotoAccueil(page);
  const mainText = normalizeWs(await page.locator('main').innerText());
  check('A: hero prochain rendez-vous', mainText.includes('Votre prochain rendez-vous :'), '');
  check('A: carte vedette + statut en langage clair', mainText.includes('Confirmé') || mainText.includes('En attente de confirmation par la clinique'), '');
  const mainLower = mainText.toLowerCase();
  check('A: Mon suivi sans anciennes KPI', !mainLower.includes('paiements impayés') && mainLower.includes('solde à régler') && mainLower.includes('dernière visite') && mainLower.includes('mes ordonnances'), '');
  check('A: aucun « dont 0 »', !mainText.includes('dont 0'), '');

  // Habituel card -> booking flow preselected.
  const habituelLink = page.locator('a[href^="/patient/rendez-vous/nouveau?medecin="]').first();
  const habituelHref = await habituelLink.getAttribute('href');
  check('A: carte « Reprendre rendez-vous avec » présente', Boolean(habituelHref), habituelHref ?? '');
  await habituelLink.click();
  await page.waitForTimeout(1200);
  const bookingText = normalizeWs(await page.locator('main').innerText().catch(() => ''));
  check(
    'booking: médecin présélectionné, étape date/heure',
    page.url().includes('medecin=') && bookingText.includes('Changer de médecin') && bookingText.includes('Étape 3 sur 4'),
    page.url()
  );
  await page.goto(`${APP_URL}/accueil`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByText('Mon suivi', { exact: true }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(400);

  // Forged medecin ids fall back safely.
  const adminToken = adminLogin.data.token;
  const forgedMedecinId = accueilBefore.medecins_habituels?.[0]?.id;
  if (forgedMedecinId) {
    await apiPatch(`/medecins/${forgedMedecinId}/actif`, { actif: false }, adminToken);
    await page.goto(`${APP_URL}/patient/rendez-vous/nouveau?medecin=${forgedMedecinId}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(1500);
    const forgedText = normalizeWs(await page.locator('main').innerText().catch(() => ''));
    check('booking: id inactif -> retour étape 1 + message', forgedText.includes('Médecin introuvable') && forgedText.includes('Toutes les spécialités'), forgedText.slice(0, 120));
    await page.goto(`${APP_URL}/patient/rendez-vous/nouveau?medecin=abc123`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForTimeout(1200);
    const malformedText = normalizeWs(await page.locator('main').innerText().catch(() => ''));
    check('booking: id malformé -> retour étape 1 + message', malformedText.includes('Médecin introuvable'), '');
    await apiPatch(`/medecins/${forgedMedecinId}/actif`, { actif: true }, adminToken);
  } else {
    check('booking: id inactif/malformé (habituel requis)', false, 'aucun médecin habituel');
  }
  await page.goto(`${APP_URL}/accueil`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByText('Mon suivi', { exact: true }).waitFor({ timeout: 30000 });
  await page.waitForTimeout(400);

  // Reporter updates the page without reload.
  const accueilPreReport = (await apiGet('/me/accueil', p1Token))?.data;
  const prochainId = accueilPreReport?.prochain_rdv?.id;
  const medecinId = accueilPreReport?.prochain_rdv?.medecin?.id;
  let newSlot = null;
  if (medecinId) {
    for (let d = 1; d < 14 && !newSlot; d++) {
      const day = new Date(Date.now() + d * 86400000);
      const pad = (n) => String(n).padStart(2, '0');
      const dayStr = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
      const cr = await apiGet(`/medecins/${medecinId}/creneaux?date=${dayStr}`, p1Token);
      const slots = cr?.data?.creneaux ?? [];
      const alt = slots.find((s) => s.date_debut !== accueilPreReport.prochain_rdv.date_debut);
      if (alt) newSlot = { dayStr, debut: alt.date_debut?.slice(11, 16) };
    }
  }
  check('reporter: créneau alternatif trouvé (API)', Boolean(newSlot), JSON.stringify(newSlot));
  if (newSlot && prochainId) {
    await page.getByRole('button', { name: 'Reporter' }).first().click();
    await page.waitForSelector('input#reporter-date', { timeout: 15000 });
    await page.locator('input#reporter-date').fill(newSlot.dayStr);
    await page.waitForTimeout(1200);
    const slotBtn = page.locator('div[role="dialog"] button', { hasText: newSlot.debut }).first();
    await slotBtn.waitFor({ timeout: 15000 });
    await slotBtn.click();
    await page.locator('div[role="dialog"]').getByRole('button', { name: 'Confirmer le report' }).click();
    await page.waitForTimeout(1800);
    const accueilPostReport = (await apiGet('/me/accueil', p1Token))?.data;
    const newDate = new Date(accueilPostReport?.prochain_rdv?.date_debut);
    const heroAfter = normalizeWs(await page.locator('main').innerText());
    check(
      'reporter: la page se met à jour sans rechargement',
      accueilPostReport?.prochain_rdv?.id === prochainId
        && accueilPostReport?.prochain_rdv?.date_debut !== accueilPreReport.prochain_rdv.date_debut
        && heroAfter.includes(`${newDate.getDate()} ${FR_MONTHS[newDate.getMonth()]}`),
      `avant=${accueilPreReport.prochain_rdv.date_debut} apres=${accueilPostReport?.prochain_rdv?.date_debut}`
    );
  }
  await ctx.close();

  // --- Sidebar labels not truncated (3840, all roles; patient also other sizes)
  const roleSessions = [
    { name: 'patient', session: p1Session, home: '/accueil' },
    { name: 'admin', session: { token: adminLogin.data.token, user: adminLogin.data.user }, home: '/admin' },
    { name: 'secretaire', session: { token: secretaireLogin.data.token, user: secretaireLogin.data.user }, home: '/secretaire' },
    { name: 'medecin', session: { token: medecinLogin.data.token, user: medecinLogin.data.user }, home: '/medecin' },
  ];
  const sidebarViolations = await (async () => {
    const violations = [];
    for (const role of roleSessions) {
      const sizes = role.name === 'patient'
        ? VIEWPORTS
        : [{ width: 3840, height: 2160 }];
      for (const vp of sizes) {
        const { ctx: c, page: p } = await newPage(vp, 'light', role.session, `sidebar-${role.name}-${vp.width}`);
        await p.goto(`${APP_URL}${role.home}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await p.waitForTimeout(1200);
        const rows = await p.evaluate(() => {
          return [...document.querySelectorAll('aside nav a')].slice(0, 12).map((a) => {
            const spans = a.querySelectorAll('span');
            const el = spans[spans.length - 1];
            if (!el || el.classList.contains('sr-only')) return null;
            return {
              label: el.textContent.trim(),
              sw: el.scrollWidth, cw: el.clientWidth,
              right: Math.round(el.getBoundingClientRect().right),
              aRight: Math.round(a.getBoundingClientRect().right),
            };
          }).filter(Boolean);
        });
        for (const row of rows) {
          if (row.sw > row.cw + 1 || row.right > row.aRight + 1) {
            violations.push(`${role.name}@${vp.width} "${row.label}" sw=${row.sw} cw=${row.cw} droit=${row.right}/${row.aRight}`);
          }
        }
        if (role.name === 'patient' && vp.width === 3840) {
          await p.evaluate(() => { const s = document.querySelector('#app-scroll'); if (s) s.scrollTop = 0; });
          await p.screenshot({ path: path.join(SHOTS_DIR, 'patient-sidebar-3840x2160-light.png') });
        }
        await c.close();
      }
    }
    return violations;
  })();
  check('sidebar: aucun libellé tronqué (4 rôles @3840, patient toutes tailles)', sidebarViolations.length === 0, sidebarViolations.slice(0, 5).join(' | '));

  // --- Screenshot matrices (3 situations × 4 viewports × light/dark)---------
  const emptyAccueil = {
    prochain_rdv: null,
    rdv_a_venir: 0,
    derniere_visite: null,
    ordonnances_recentes: { ordonnances: [], total: 0 },
    consultations_recentes: { consultations: [], total: 0 },
    solde: { reste_total: 0, nb_dossiers: 0, liste: [] },
    medecins_habituels: [],
    fiche_sante: { groupe_sanguin: null, allergies: null, mutuelle: null, champs_manquants: ['telephone', 'adresse', 'mutuelle'] },
  };
  const situations = [
    { id: 'A', session: p1Session, interceptEmpty: false },
    { id: 'B', session: situationB ? { token: situationB.token, user: situationB.user } : p1Session, interceptEmpty: false },
    { id: 'C', session: p1Session, interceptEmpty: true },
  ];
  for (const situation of situations) {
    for (const theme of ['light', 'dark']) {
      for (const viewport of VIEWPORTS) {
        const { ctx: c, page: p } = await newPage(viewport, theme, situation.session, `shot-${situation.id}-${viewport.width}-${theme}`);
        if (situation.interceptEmpty) {
          await p.route('**/api/me/accueil', async (route) => {
            await route.fulfill({
              contentType: 'application/json',
              body: JSON.stringify({ success: true, data: emptyAccueil, message: 'Accueil patient récupéré avec succès.' }),
            });
          });
        }
        await p.goto(`${APP_URL}/accueil`, { waitUntil: 'domcontentloaded', timeout: 60000 });
        await p.getByText('Mon suivi', { exact: true }).waitFor({ timeout: 30000 });
        await p.waitForTimeout(500);
        await p.evaluate(() => { const s = document.querySelector('#app-scroll'); if (s) s.scrollTop = 0; });
        await p.waitForTimeout(150);
        await p.screenshot({ path: path.join(SHOTS_DIR, `patient-${situation.id}-${viewport.width}x${viewport.height}-${theme}.png`) });
        await c.close();
      }
    }
  }
  check('matrice captures 3 situations × 4 tailles × clair/foncé terminée', true, '23 captures patient-*.png');
} catch (error) {
  fail++;
  console.log(`[FAIL] exception: ${error.message}`);
} finally {
  await browser.close();
}

check('/me/accueil: aucun texte médical (réseau)', accueilMedicalLeaks.length === 0, accueilMedicalLeaks.slice(0, 5).join(' | '));
check('zéro erreur console', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));

console.log(`\n=== PATIENT CHECK: PASS=${pass} FAIL=${fail} ===`);
process.exit(fail === 0 ? 0 : 1);
