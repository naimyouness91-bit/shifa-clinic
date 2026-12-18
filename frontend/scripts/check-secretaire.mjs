// Playwright check for the secretaire dashboard (/secretaire).
//
// Requires: backend + frontend dev servers running on a seeded DB and
// playwright-core (or playwright):
//   npm i -D playwright-core
// or set PLAYWRIGHT_CORE_PATH to an existing playwright-core entry file.
// A system Edge is used when present (EDGE_PATH/CHROME_PATH override it).
// The script runs `npm run demo:today` itself when possible so today/tomorrow
// have demo appointments (best effort: on a day nobody works it is skipped).
//
// Verifies: an unpaid finished row shows Encaisser, a payment made from the
// dashboard updates the row to "Payé" plus the À encaisser KPI and the Caisse
// du jour without reload, Confirmer on a Demain item decrements "À confirmer",
// the KPI "À encaisser" equals the figure shown on /paiements, no medical
// field appears in any network response, and the admin/medecin dashboards are
// unchanged. Zero console errors are required. Screenshots are written to
// ../../screenshots/secretaire-*.png (4 viewports × light/dark, end-of-day
// state at real now, empty-day state via an intercepted empty resume).
//
// Usage (from frontend/): node scripts/check-secretaire.mjs
// Env: APP_URL (default http://localhost:5173), API_URL (default
// http://localhost:3000/api), SCREENSHOTS_DIR (default ../../screenshots).

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const API_URL = process.env.API_URL ?? 'http://localhost:3000/api';
const SHOTS_DIR = process.env.SCREENSHOTS_DIR ?? path.resolve(HERE, '..', '..', 'screenshots');
const VIEWPORTS = [
  { width: 1920, height: 1080 },
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
  { width: 3840, height: 2160 },
];
const MEDICAL_KEYS = ['diagnostic', 'symptomes', 'traitement', 'poids_kg', 'taille_cm', 'temperature'];

let pass = 0;
let fail = 0;
function check(name, condition, detail = '') {
  if (condition) {
    pass++;
    console.log(`[PASS] ${name} ${detail}`);
  } else {
    fail++;
    console.log(`[FAIL] ${name} ${detail}`);
  }
}

async function loadPlaywright() {
  const specs = ['playwright-core', 'playwright', process.env.PLAYWRIGHT_CORE_PATH].filter(Boolean);
  for (const spec of specs) {
    try {
      const url = /^[A-Za-z]:[\\/]/.test(spec) ? pathToFileURL(spec).href : spec;
      return await import(url);
    } catch {
      /* try next */
    }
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

function formatMoneyExpected(value) {
  const amount = Number(value ?? 0);
  const [intPart, decPart] = Math.abs(amount).toFixed(2).split('.');
  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${amount < 0 ? '-' : ''}${grouped},${decPart} MAD`;
}

async function apiPost(pathname, body) {
  const res = await fetch(`${API_URL}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function apiGet(pathname, token) {
  const res = await fetch(`${API_URL}${pathname}`, { headers: { Authorization: `Bearer ${token}` } });
  return res.json();
}

const pw = await loadPlaywright();
if (!pw?.chromium) {
  console.error('playwright-core introuvable : lancez « npm i -D playwright-core » dans frontend/ ou définissez PLAYWRIGHT_CORE_PATH.');
  process.exit(1);
}

fs.mkdirSync(SHOTS_DIR, { recursive: true });

// Best-effort demo data for today/tomorrow.
const demoRun = spawnSync(process.execPath, ['scripts/demo-today.js'], {
  cwd: path.resolve(HERE, '..', '..', 'backend'),
  encoding: 'utf8',
  timeout: 120000,
});
if (demoRun.status !== 0) {
  console.log(`[WARN] demo:today non appliqué (code ${demoRun.status}) : ${(demoRun.stderr || demoRun.stdout || '').trim().split('\n').pop()}`);
} else {
  console.log('[INFO] demo:today appliqué.');
}

const consoleErrors = [];
const medicalLeaks = [];

const secretaireLogin = await apiPost('/auth/login', { email: 'secretaire@clinique.ma', password: 'Test1234!' });
const secretaireToken = secretaireLogin?.data?.token;
const secretaireUser = secretaireLogin?.data?.user;
const adminLogin = await apiPost('/auth/login', { email: 'admin@clinique.ma', password: 'Test1234!' });
const medecinLogin = await apiPost('/auth/login', { email: 'dr.alami@clinique.ma', password: 'Test1234!' });
if (!secretaireToken || !adminLogin?.data?.token || !medecinLogin?.data?.token) {
  console.error('Connexions API impossibles (backend démarré et base seedée ?).');
  process.exit(1);
}

const resumeBefore = (await apiGet('/reception/resume', secretaireToken))?.data;
const paiementsResume = (await apiGet('/paiements/resume', secretaireToken))?.data;
check('API reception/resume lisible', Boolean(resumeBefore?.compteurs), JSON.stringify(resumeBefore?.compteurs ?? null));
check(
  'API: a_encaisser == /paiements/resume',
  resumeBefore?.a_encaisser?.nb === paiementsResume?.nb_dossiers_a_solder
    && Number(resumeBefore?.a_encaisser?.total) === Number(paiementsResume?.total_a_encaisser),
  `reception=${resumeBefore?.a_encaisser?.nb}/${resumeBefore?.a_encaisser?.total} resume=${paiementsResume?.nb_dossiers_a_solder}/${paiementsResume?.total_a_encaisser}`
);

const exe = browserExecutable();
const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });

async function newPage(viewport, theme, session, tag, trackMedical = true) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(
    (s) => {
      try {
        localStorage.setItem('shifa_token', s.token);
        localStorage.setItem('shifa_user', JSON.stringify(s.user));
        localStorage.setItem('shifa_theme', s.theme);
      } catch {
        /* about:blank */
      }
    },
    { token: session.token, user: session.user, theme }
  );
  const page = await ctx.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`[${tag}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => consoleErrors.push(`[${tag}] pageerror: ${err.message}`));
  page.on('response', async (res) => {
    // Medical-field tracking is scoped to the secretaire session contexts:
    // the medecin dashboard legitimately loads his own consultations.
    if (!trackMedical || !res.url().includes('/api/')) return;
    try {
      const text = await res.text();
      for (const key of MEDICAL_KEYS) {
        if (text.includes(`"${key}"`)) medicalLeaks.push(`${res.url()} :: ${key}`);
      }
      if (/"notes"\s*:/.test(text) && !res.url().includes('/design')) {
        // RDV/consultation payloads may carry notes on other pages; the
        // dashboard session only calls reception + paiements resumes.
        medicalLeaks.push(`${res.url()} :: "notes"`);
      }
    } catch {
      /* body already consumed */
    }
  });
  return { ctx, page };
}

const secretaireSession = { token: secretaireToken, user: secretaireUser };

function kpiCardText(page, label) {
  return page.evaluate((lbl) => {
    const labelEl = [...document.querySelectorAll('p')].find((p) => p.textContent.trim() === lbl);
    const card = labelEl?.closest('section');
    return card ? card.textContent : '';
  }, label);
}

try {
  const { ctx, page } = await newPage({ width: 1920, height: 1080 }, 'light', secretaireSession, 'secretaire-1920');
  await page.goto(`${APP_URL}/secretaire`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByText('Caisse du jour').waitFor({ timeout: 30000 });
  await page.waitForTimeout(500);

  const mainText = normalizeWs(await page.locator('main').innerText());
  check('dashboard: hero présent, aucun « dont 0 »', /(Bonjour|Bon après-midi|Bonsoir),/.test(mainText) && !mainText.includes('dont 0'), '');
  check('dashboard: ancien libellé « Paiements impayés » absent', !mainText.includes('Paiements impayés'), '');
  const apostropheFold = (s) => s.replace(/[’‘]/g, "'");
  check(
    'dashboard: KPIs présents',
    ['Rendez-vous aujourd’hui', 'À confirmer', 'À encaisser', 'Caisse du jour'].every((l) => apostropheFold(mainText.toLowerCase()).includes(apostropheFold(normalizeWs(l).toLowerCase()))),
    ''
  );
  check('dashboard: carte Programme du jour + segmentée', mainText.includes('Programme du jour') && mainText.includes('Chronologique') && mainText.includes('Par médecin'), '');

  const expectedTotal = normalizeWs(formatMoneyExpected(paiementsResume.total_a_encaisser));
  const dashKpiText = normalizeWs(await kpiCardText(page, 'À encaisser'));
  check('KPI À encaisser (dashboard) == /paiements/resume', dashKpiText.includes(expectedTotal), `attendu=${expectedTotal} carte=${dashKpiText.slice(0, 80)}`);

  await page.screenshot({ path: path.join(SHOTS_DIR, 'secretaire-1920x1080-light.png') });

  // The figure shown on /paiements (same moment, before any mutation).
  await page.goto(`${APP_URL}/paiements?tab=a-encaisser`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(
    (expected) => document.body.innerText.replace(/\s/g, ' ').includes(expected),
    expectedTotal,
    { timeout: 30000 }
  );
  check('KPI À encaisser == figure affichée sur /paiements', true, expectedTotal);
  await page.goto(`${APP_URL}/secretaire`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.getByText('Caisse du jour').waitFor({ timeout: 30000 });
  await page.waitForTimeout(400);

  // Unpaid finished row -> Encaisser from the dashboard.
  const unpaid = (resumeBefore.aujourdhui ?? []).find(
    (r) => r.statut === 'termine' && r.reste_a_payer !== null && Number(r.reste_a_payer) > 0
  );
  check('ligne terminée impayée présente (API)', Boolean(unpaid), unpaid ? `${unpaid.patient?.prenom} ${unpaid.patient?.nom} reste=${unpaid.reste_a_payer}` : '');
  const caisseBefore = normalizeWs(await kpiCardText(page, 'Caisse du jour'));
  const encaisserBefore = normalizeWs(await kpiCardText(page, 'À encaisser'));

  if (unpaid) {
    const patientName = `${unpaid.patient.prenom} ${unpaid.patient.nom}`;
    const row = page.locator('li').filter({ hasText: patientName }).filter({ hasText: 'Encaisser ·' }).first();
    const encaisserBtn = row.getByRole('button', { name: /Encaisser ·/ }).first();
    check('ligne impayée: bouton Encaisser visible', await encaisserBtn.isVisible().catch(() => false), patientName);
    await encaisserBtn.click();
    await page.waitForSelector('aside[role="dialog"]', { timeout: 15000 });
    check('drawer Encaisser ouvert depuis le dashboard', normalizeWs(await page.locator('aside[role="dialog"]').innerText()).includes('Encaisser un paiement'), '');
    await page.locator('aside[role="dialog"]').getByRole('button', { name: /^Encaisser / }).click();
    await page.waitForSelector('aside[role="dialog"]', { state: 'detached', timeout: 20000 });
    await page.waitForTimeout(800);

    const rowAfter = page.locator('li').filter({ hasText: patientName }).first();
    const rowAfterText = normalizeWs(await rowAfter.innerText().catch(() => ''));
    check('après paiement: ligne passée à « Payé » sans rechargement', rowAfterText.includes('Payé') && !rowAfterText.includes('Encaisser ·'), rowAfterText.slice(0, 100));
    const encaisserAfter = normalizeWs(await kpiCardText(page, 'À encaisser'));
    const caisseAfter = normalizeWs(await kpiCardText(page, 'Caisse du jour'));
    check('après paiement: KPI À encaisser mis à jour', encaisserAfter !== encaisserBefore, `${encaisserBefore.slice(0, 60)} -> ${encaisserAfter.slice(0, 60)}`);
    check('après paiement: KPI Caisse du jour mis à jour', caisseAfter !== caisseBefore, `${caisseBefore.slice(0, 60)} -> ${caisseAfter.slice(0, 60)}`);
  }

  // Confirmer on a Demain item decrements "À confirmer".
  const resumeMid = (await apiGet('/reception/resume', secretaireToken))?.data;
  const demainFirst = resumeMid?.demain_a_confirmer?.[0];
  check('demain: au moins un rendez-vous à confirmer (API)', Boolean(demainFirst), demainFirst ? `${demainFirst.patient?.prenom} ${demainFirst.patient?.nom}` : '');
  if (demainFirst) {
    const demainName = `${demainFirst.patient.prenom} ${demainFirst.patient.nom}`;
    const confirmerMatch = normalizeWs(await kpiCardText(page, 'À confirmer')).match(/À confirmer\s*(\d+)/i);
    const confirmerBefore = confirmerMatch ? Number(confirmerMatch[1]) : resumeMid.compteurs.a_confirmer;
    const demainRow = page.locator('li').filter({ hasText: demainName }).filter({ hasText: 'Appeler' }).first();
    await demainRow.getByRole('button', { name: 'Confirmer' }).click();
    await page.waitForTimeout(1200);
    const resumeAfterConfirmer = (await apiGet('/reception/resume', secretaireToken))?.data;
    check(
      'confirmer (demain): compteur À confirmer décrémenté',
      resumeAfterConfirmer.compteurs.a_confirmer === resumeMid.compteurs.a_confirmer - 1,
      `${resumeMid.compteurs.a_confirmer} -> ${resumeAfterConfirmer.compteurs.a_confirmer} (avant UI=${confirmerBefore})`
    );
  }

  // Row click opens the RDV detail drawer (deep link ?rdv=ID).
  const firstRow = page.locator('main li').first();
  await firstRow.click();
  await page.waitForSelector('aside[role="dialog"]', { timeout: 15000 }).catch(() => {});
  const drawerVisible = await page.locator('aside[role="dialog"]').isVisible().catch(() => false);
  check('clic ligne: drawer détail RDV ouvert (?rdv=)', drawerVisible && page.url().includes('rdv='), page.url());
  if (drawerVisible) {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
  await ctx.close();

  // Empty day (intercepted empty resume): empty states render.
  {
    const { ctx: c2, page: p2 } = await newPage({ width: 1920, height: 1080 }, 'light', secretaireSession, 'secretaire-empty');
    await p2.route('**/api/reception/resume', async (route) => {
      await route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          data: {
            aujourdhui: [],
            compteurs: { rdv_total: 0, restants: 0, termines: 0, absents: 0, a_confirmer: 0, a_confirmer_demain: 0, demain_total: 0 },
            demain_a_confirmer: [],
            caisse: { encaisse_aujourdhui: 0, nb_paiements: 0, par_mode: { especes: 0, carte: 0, cheque: 0, virement: 0, mutuelle: 0 } },
            a_encaisser: { nb: 0, total: 0, nb_plus_90j: 0, liste: [] },
          },
          message: 'Résumé accueil récupéré.',
        }),
      });
    });
    await p2.goto(`${APP_URL}/secretaire`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p2.getByText('Caisse du jour').waitFor({ timeout: 30000 });
    await p2.waitForTimeout(500);
    const emptyText = normalizeWs(await p2.locator('main').innerText());
    check(
      'jour vide: états vides rendus',
      emptyText.includes("Aucun rendez-vous aujourd'hui") && emptyText.includes('Tout est à jour, aucun solde à encaisser.') && emptyText.includes('Tous les rendez-vous de demain sont confirmés.'),
      ''
    );
    await p2.screenshot({ path: path.join(SHOTS_DIR, 'secretaire-empty-light.png') });
    await c2.close();
  }

  // Admin + medecin dashboards unchanged.
  {
    const { ctx: c3, page: p3 } = await newPage({ width: 1920, height: 1080 }, 'light', { token: adminLogin.data.token, user: adminLogin.data.user }, 'admin-dash', false);
    await p3.goto(`${APP_URL}/admin`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p3.waitForTimeout(1500);
    const adminText = normalizeWs(await p3.locator('main').innerText().catch(() => ''));
    check('dashboard admin inchangé', adminText.toLowerCase().includes('revenus ce mois') && adminText.toLowerCase().includes('patients') && /(Bonjour|Bon après-midi|Bonsoir), Hicham Tazi/.test(adminText), adminText.slice(0, 80));
    await c3.close();
  }
  {
    const { ctx: c4, page: p4 } = await newPage({ width: 1920, height: 1080 }, 'light', { token: medecinLogin.data.token, user: medecinLogin.data.user }, 'medecin-dash', false);
    await p4.goto(`${APP_URL}/medecin`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await p4.waitForTimeout(1500);
    const medText = normalizeWs(await p4.locator('main').innerText().catch(() => ''));
    check('dashboard médecin inchangé', medText.toLowerCase().includes('consultations ce mois') && /(Bonjour|Bon après-midi|Bonsoir), Dr Sara Alami/.test(medText), medText.slice(0, 80));
    await c4.close();
  }

  // Screenshot matrix (current state at real now).
  for (const theme of ['light', 'dark']) {
    for (const viewport of VIEWPORTS) {
      const { ctx: c5, page: p5 } = await newPage(viewport, theme, secretaireSession, `matrix-${viewport.width}-${theme}`);
      await p5.goto(`${APP_URL}/secretaire`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await p5.getByText('Caisse du jour').waitFor({ timeout: 30000 });
      await p5.waitForTimeout(500);
      // The divider scrolls into view on load (by design); capture from top.
      await p5.evaluate(() => { const s = document.querySelector('#app-scroll'); if (s) s.scrollTop = 0; });
      await p5.waitForTimeout(200);
      await p5.screenshot({ path: path.join(SHOTS_DIR, `secretaire-${viewport.width}x${viewport.height}-${theme}.png`) });
      await c5.close();
    }
  }
} catch (error) {
  fail++;
  console.log(`[FAIL] exception: ${error.message}`);
} finally {
  await browser.close();
}

check('aucun champ médical dans les réponses réseau', medicalLeaks.length === 0, medicalLeaks.slice(0, 5).join(' | '));
check('zéro erreur console', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));

console.log(`\n=== SECRETAIRE CHECK: PASS=${pass} FAIL=${fail} ===`);
process.exit(fail === 0 ? 0 : 1);
