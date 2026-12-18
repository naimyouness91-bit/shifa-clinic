// Vérification Playwright des salutations des quatre tableaux de bord.
//
// Nécessite le backend et le frontend de démonstration, ainsi que
// playwright-core (ou PLAYWRIGHT_CORE_PATH). L'horloge du navigateur est
// simulée avec page.clock : aucune attente réelle de plusieurs heures.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const API_URL = process.env.API_URL ?? 'http://localhost:3000/api';
const TZ = 'Europe/Paris';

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
  ].filter(Boolean);
  return candidates.find((c) => fs.existsSync(c));
}

const normalizeWs = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const pw = await loadPlaywright();
if (!pw?.chromium) {
  console.error('playwright-core introuvable : lancez « npm i -D playwright-core » dans frontend/ ou définissez PLAYWRIGHT_CORE_PATH.');
  process.exit(1);
}

const consoleErrors = [];
const exe = browserExecutable();
const browser = await pw.chromium.launch({ headless: true, ...(exe ? { executablePath: exe } : {}) });

async function login(email) {
  const res = await fetch(`${API_URL}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'Test1234!' }),
  });
  const json = await res.json();
  return json?.data;
}

async function newPage(session, tag, viewport = { width: 1440, height: 900 }) {
  const ctx = await browser.newContext({ viewport, timezoneId: TZ });
  await ctx.addInitScript(
    (s) => {
      try {
        localStorage.setItem('shifa_token', s.token);
        localStorage.setItem('shifa_user', JSON.stringify(s.user));
      } catch { /* about:blank */ }
    },
    { token: session.token, user: session.user }
  );
  const page = await ctx.newPage();
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoleErrors.push(`[${tag}] ${msg.text()}`);
  });
  page.on('pageerror', (err) => consoleErrors.push(`[${tag}] pageerror: ${err.message}`));
  return { ctx, page };
}

const dashboards = [
  { role: 'patient', path: '/accueil', email: 'patient1@test.ma' },
  { role: 'admin', path: '/admin', email: 'admin@clinique.ma' },
  { role: 'secretaire', path: '/secretaire', email: 'secretaire@clinique.ma' },
  { role: 'medecin', path: '/medecin', email: 'dr.alami@clinique.ma' },
];
for (const dash of dashboards) {
  dash.session = await login(dash.email);
  if (!dash.session?.token) {
    console.error(`Connexion impossible pour ${dash.role} (backend démarré et base seedée ?).`);
    process.exit(1);
  }
}

const times = [
  { label: '08:30', iso: '2026-12-18T08:30:00+01:00', greeting: 'Bonjour' },
  { label: '14:00', iso: '2026-12-18T14:00:00+01:00', greeting: 'Bon après-midi' },
  { label: '21:15', iso: '2026-12-18T21:15:00+01:00', greeting: 'Bonsoir' },
];

const names = new Map();
const heights = new Map();

for (const time of times) {
  for (const dash of dashboards) {
    const tag = `${dash.role}-${time.label}`;
    const { ctx, page } = await newPage(dash.session, tag);
    await page.clock.install({ time: new Date(time.iso) });
    await page.clock.setFixedTime(new Date(time.iso));
    await page.goto(`${APP_URL}${dash.path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const h1 = page.getByRole('heading', { level: 1 }).first();
    await h1.waitFor({ timeout: 30000 });
    await page.waitForTimeout(300);

    const text = normalizeWs(await h1.innerText());
    const name = text.includes(',') ? text.slice(text.indexOf(',') + 1).trim() : '';
    check(`${dash.role} ${time.label}: ${time.greeting}`, text === `${time.greeting}, ${name}`, text);
    check(`${dash.role} ${time.label}: nom affiché inchangé`, names.get(dash.role) === undefined || names.get(dash.role) === name, name);
    names.set(dash.role, name);
    check(`${dash.role} ${time.label}: pas d'aria-live`, (await h1.getAttribute('aria-live')) === null, '');

    const height = Math.round((await h1.boundingBox())?.height ?? 0);
    if (heights.has(dash.role)) {
      check(`${dash.role} ${time.label}: hauteur du hero stable`, heights.get(dash.role) === height, `${heights.get(dash.role)} -> ${height}`);
    }
    heights.set(dash.role, height);
    await ctx.close();
  }
}

// Passage de 11:59 à 12:01 sans rechargement, sur le tableau de bord admin
// en desktop et en mobile (cas où « Bon après-midi » prend une ligne de plus).
for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
  const label = `${viewport.width}x${viewport.height}`;
  const admin = dashboards.find((d) => d.role === 'admin');
  const { ctx, page } = await newPage(admin.session, `admin-cross-noon-${label}`, viewport);
  await page.clock.install({ time: new Date('2026-12-18T11:58:30+01:00') });
  await page.goto(`${APP_URL}${admin.path}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  const h1 = page.getByRole('heading', { level: 1 }).first();
  await h1.waitFor({ timeout: 30000 });
  await page.clock.pauseAt(new Date('2026-12-18T11:59:00+01:00'));

  const before = normalizeWs(await h1.innerText());
  const beforeBox = await h1.boundingBox();
  await page.evaluate(() => {
    window.__greetingNoReload = true;
    window.__greetingHeroNode = document.querySelector('h1');
  });

  await page.clock.fastForward(2 * 60 * 1000); // 12:01, l'intervalle d'une minute est déclenché.
  let after = before;
  for (let i = 0; i < 40; i += 1) {
    after = normalizeWs(await h1.innerText());
    if (after.startsWith('Bon après-midi,')) break;
    await wait(100);
  }
  const afterBox = await h1.boundingBox();
  const stable = await page.evaluate(() => (
    window.__greetingNoReload === true && window.__greetingHeroNode === document.querySelector('h1')
  ));

  check(`passage 12:00 ${label}: Bonjour -> Bon après-midi`, before.startsWith('Bonjour,') && after.startsWith('Bon après-midi,'), `${before} -> ${after}`);
  check(`passage 12:00 ${label}: nom inchangé`, before.slice(before.indexOf(',') + 1).trim() === after.slice(after.indexOf(',') + 1).trim(), after);
  check(`passage 12:00 ${label}: aucun rechargement`, stable, '');
  check(`passage 12:00 ${label}: hauteur du hero inchangée`, Math.round(beforeBox.height) === Math.round(afterBox.height), `${Math.round(beforeBox.height)} -> ${Math.round(afterBox.height)}`);
  check(`passage 12:00 ${label}: pas d'aria-live`, (await h1.getAttribute('aria-live')) === null, '');
  await ctx.close();
}

check('zéro erreur console', consoleErrors.length === 0, consoleErrors.slice(0, 5).join(' | '));
await browser.close();
console.log(`RÉSULTAT: ${pass} PASS / ${fail} FAIL`);
process.exitCode = fail === 0 ? 0 : 1;
