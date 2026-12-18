// Playwright check for the admin Utilisateurs page (/admin/utilisateurs).
//
// Requires: backend + frontend dev servers running on a seeded demo DB
// (cd backend && npm run db:init && npm run seed && npm run seed:demo),
// and playwright-core (or playwright):
//   npm i -D playwright-core
// or set PLAYWRIGHT_CORE_PATH to an existing playwright-core entry file.
// A system Edge is used when present (EDGE_PATH/CHROME_PATH override it).
//
// Verifies: tab counts match the API compteurs, the "jamais connecté"
// filter narrows the list, the detail drawer opens from a row and by deep
// link (?user=ID), a fresh login updates the last connection shown, and
// self-deactivation is impossible. Zero console errors are required.
// Screenshots are written to ../../screenshots/utilisateurs-*.png for the
// 1920x1080 / 1440x900 / 390x844 / 3840x2160 viewports in light and dark.
//
// Usage (from frontend/): node scripts/check-utilisateurs.mjs
// Env: APP_URL (default http://localhost:5173), API_URL (default
// http://localhost:3000/api), SCREENSHOTS_DIR (default ../../screenshots).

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

async function apiPost(pathname, body) {
  const res = await fetch(`${API_URL}${pathname}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function apiGet(pathname, token) {
  const res = await fetch(`${API_URL}${pathname}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  return res.json();
}

const pw = await loadPlaywright();
if (!pw?.chromium) {
  console.error('playwright-core introuvable : lancez « npm i -D playwright-core » dans frontend/ ou définissez PLAYWRIGHT_CORE_PATH.');
  process.exit(1);
}

fs.mkdirSync(SHOTS_DIR, { recursive: true });

const consoleErrors = [];
const adminLogin = await apiPost('/auth/login', { email: 'admin@clinique.ma', password: 'Test1234!' });
const adminToken = adminLogin?.data?.token;
const adminUser = adminLogin?.data?.user;
if (!adminToken) {
  console.error('Connexion admin impossible via API (backend démarré et base seedée ?).');
  process.exit(1);
}
const compteurs = (await apiGet('/admin/users/compteurs', adminToken))?.data;
check('API compteurs lisibles', Boolean(compteurs?.total), JSON.stringify(compteurs));

const exe = browserExecutable();
const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });

async function newPage(viewport, theme) {
  const ctx = await browser.newContext({ viewport });
  await ctx.addInitScript(
    (session) => {
      try {
        localStorage.setItem('shifa_token', session.token);
        localStorage.setItem('shifa_user', JSON.stringify(session.user));
        localStorage.setItem('shifa_theme', session.theme);
      } catch {
        /* about:blank has no storage access */
      }
    },
    { token: adminToken, user: adminUser, theme }
  );
  const page = await ctx.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`[${viewport.width}x${viewport.height}/${theme}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => consoleErrors.push(`[${viewport.width}x${viewport.height}/${theme}] pageerror: ${err.message}`));
  return { ctx, page };
}

async function waitTableReady(page) {
  await page.waitForFunction(
    () => document.querySelector('tbody tr')?.textContent.includes('@'),
    null,
    { timeout: 30000 }
  );
}

try {
  // --- Main assertions at 1920x1080 light -----------------------------------
  const { ctx, page } = await newPage({ width: 1920, height: 1080 }, 'light');
  await page.goto(`${APP_URL}/admin/utilisateurs`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitTableReady(page);
  await page.waitForTimeout(400);

  const bodyText = await page.locator('main').innerText();
  const tabsText = await page.getByRole('tablist').innerText().catch(() => '');
  const tabsNorm = tabsText.replace(/\s+/g, ' ').trim().replace(/(\D) (\d)/g, '$1$2');
  check(
    'onglets: compteurs Équipe/Patients/Tous affichés',
    tabsNorm.includes(`Équipe${compteurs.equipe}`) && tabsNorm.includes(`Patients${compteurs.patients}`) && tabsNorm.includes(`Tous${compteurs.total}`),
    `tabs=${tabsNorm}`
  );
  check('compteur titre = équipe (défaut)', bodyText.includes(`${compteurs.equipe} utilisateurs`), '');
  check('insight strip visible (jamais connectés > 0)', compteurs.equipe_jamais_connectes > 0 && bodyText.includes('ne s’est jamais connecté'), `jamais=${compteurs.equipe_jamais_connectes}`);

  // Jamais connecté filter (via the insight strip button) narrows the list.
  await page.getByRole('button', { name: 'Voir ces comptes' }).click();
  await page.waitForFunction(
    (expected) => document.body.textContent.includes(`${expected} utilisateur`),
    compteurs.equipe_jamais_connectes,
    { timeout: 15000 }
  );
  const jamaisText = await page.locator('main').innerText();
  check('filtre jamais connecté: compteur réduit', Number(compteurs.equipe_jamais_connectes) < Number(compteurs.equipe), `jamais=${compteurs.equipe_jamais_connectes} equipe=${compteurs.equipe}`);
  check('filtre jamais connecté: URL synchronisée', page.url().includes('connexion=jamais'), page.url());
  check('filtre jamais connecté: « Jamais connecté » visible', jamaisText.includes('Jamais connecté'), '');
  // URL syncced with replace:true: goBack would leave the app, so reload clean.
  await page.goto(`${APP_URL}/admin/utilisateurs`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitTableReady(page);

  // Drawer opens from a row click.
  const firstRow = page.locator('tbody tr').first();
  await firstRow.click();
  await page.waitForSelector('aside[role="dialog"]', { timeout: 15000 });
  check('drawer ouvert au clic sur une ligne', page.url().includes('user='), page.url());
  const drawerText = await page.locator('aside[role="dialog"]').innerText();
  check('drawer: détail visible (e-mail / création)', drawerText.includes('@') && drawerText.toLowerCase().includes('créé le'), '');
  await page.screenshot({ path: path.join(SHOTS_DIR, 'utilisateurs-1920x1080-light-drawer.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // Fresh login updates the last connection shown (patient1, via API login).
  await page.getByRole('tab', { name: /Patients/ }).click();
  await page.waitForFunction(
    (expected) => document.body.textContent.includes(`${expected} utilisateurs`),
    compteurs.patients,
    { timeout: 15000 }
  );
  check('onglet Patients: compteur titre = patients', true, `patients=${compteurs.patients}`);
  const patientRow = page.locator('tbody tr', { hasText: 'patient1@test.ma' }).first();
  const beforeTitle = await patientRow.locator('td').nth(3).locator('span').first().getAttribute('title').catch(() => null);
  await apiPost('/auth/login', { email: 'patient1@test.ma', password: 'Test1234!' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await waitTableReady(page);
  await page.waitForTimeout(400);
  const afterRow = page.locator('tbody tr', { hasText: 'patient1@test.ma' }).first();
  const afterTitle = await afterRow.locator('td').nth(3).locator('span').first().getAttribute('title').catch(() => null);
  const afterText = await afterRow.locator('td').nth(3).innerText();
  check(
    'connexion fraîche: dernière connexion mise à jour',
    /à l’instant|il y a \d+ min/.test(afterText) && afterTitle !== beforeTitle,
    `avant=${beforeTitle} apres=${afterTitle} texte=${afterText}`
  );

  // Deep link ?user=ID opens the drawer directly.
  const patient1 = (await apiGet('/admin/users?search=patient1@test.ma', adminToken))?.data?.users?.[0];
  await page.goto(`${APP_URL}/admin/utilisateurs?user=${patient1.id}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('aside[role="dialog"]', { timeout: 15000 });
  const deepText = await page.locator('aside[role="dialog"]').innerText();
  check('deep link ?user=ID: drawer du patient', deepText.includes('patient1@test.ma') && deepText.includes('Voir le dossier patient'), '');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  // Self-deactivation is impossible (drawer of the connected admin).
  await page.goto(`${APP_URL}/admin/utilisateurs?user=${adminUser.id}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForSelector('aside[role="dialog"]', { timeout: 15000 });
  const selfText = await page.locator('aside[role="dialog"]').innerText();
  const selfDisabled = await page.locator('aside[role="dialog"] button', { hasText: 'Désactiver' }).first().isDisabled().catch(() => false);
  check(
    'auto-désactivation impossible (bouton désactivé + raison visible)',
    selfDisabled && selfText.includes('Vous ne pouvez pas désactiver votre propre compte'),
    ''
  );
  await ctx.close();

  // --- Screenshot matrix (Équipe tab) + Patients/drawer captures ------------
  for (const theme of ['light', 'dark']) {
    for (const viewport of VIEWPORTS) {
      const { ctx: c2, page: p2 } = await newPage(viewport, theme);
      await p2.goto(`${APP_URL}/admin/utilisateurs`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await waitTableReady(p2);
      await p2.waitForTimeout(400);
      await p2.screenshot({ path: path.join(SHOTS_DIR, `utilisateurs-${viewport.width}x${viewport.height}-${theme}-equipe.png`) });

      if (viewport.width === 1920 || viewport.width === 390) {
        await p2.getByRole('tab', { name: /Patients/ }).click();
        await p2.waitForFunction(
          (expected) => document.body.textContent.includes(`${expected} utilisateurs`),
          compteurs.patients,
          { timeout: 15000 }
        );
        await p2.waitForTimeout(400);
        await p2.screenshot({ path: path.join(SHOTS_DIR, `utilisateurs-${viewport.width}x${viewport.height}-${theme}-patients.png`) });

        if (viewport.width === 1920) {
          await p2.locator('tbody tr').first().click();
          await p2.waitForSelector('aside[role="dialog"]', { timeout: 15000 });
          await p2.waitForTimeout(300);
          await p2.screenshot({ path: path.join(SHOTS_DIR, `utilisateurs-${viewport.width}x${viewport.height}-${theme}-drawer.png`) });
        }
      }
      await c2.close();
    }
  }
} catch (error) {
  fail++;
  console.log(`[FAIL] exception: ${error.message}`);
} finally {
  await browser.close();
}

check('zéro erreur console', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));

console.log(`\n=== UTILISATEURS CHECK: PASS=${pass} FAIL=${fail} ===`);
process.exit(fail === 0 ? 0 : 1);
