// WCAG contrast check for every Badge variant (which also covers every
// RDV/paiement StatusBadge, since statuses reuse these variants).
//
// Preferred mode (Playwright): renders the real Badge components on the
// dev-only /design page in light and dark themes and measures computed
// styles. Requires playwright-core (or playwright) and the Vite dev
// server running (default http://localhost:5173, override with APP_URL).
//   npm i -D playwright-core   (or set PLAYWRIGHT_CORE_PATH)
//
// Fallback mode (no Playwright available): computes ratios directly from
// tailwind.config.js tokens + Badge.jsx variant classes + index.css vars.
//
// Exit code 0 only if every variant passes >= 4.5:1 in both themes.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const FRONTEND = path.join(HERE, '..');
const APP_URL = process.env.APP_URL ?? 'http://localhost:5173';
const MIN_RATIO = 4.5;

const VARIANTS = [
  { name: 'teal (confirmé)', match: 'Primaire' },
  { name: 'slate (terminé/neutre)', match: 'Neutre' },
  { name: 'green (payé)', match: 'Succès' },
  { name: 'amber (en attente/partiel)', match: 'Attention' },
  { name: 'orange (absent)', match: 'Sable' },
  { name: 'red (annulé/impayé)', match: 'Danger' },
  { name: 'sky (info)', match: 'Info' },
];
const STATUSES = ['En attente', 'Confirmé', 'Terminé', 'Annulé', 'Absent', 'Payé', 'Partiel', 'Impayé'];

function parseRgb(str) {
  const m = /rgba?\(([^)]+)\)/.exec(str ?? '');
  if (!m) return null;
  const parts = m[1].split(',').map((s) => parseFloat(s));
  return parts.slice(0, 3);
}
function luminance([r, g, b]) {
  const f = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratioOf(fg, bg) {
  const l1 = luminance(fg);
  const l2 = luminance(bg);
  const [hi, lo] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (hi + 0.05) / (lo + 0.05);
}
function hexToRgb(hex) {
  const c = hex.replace('#', '');
  return [0, 2, 4].map((i) => parseInt(c.substr(i, 2), 16));
}
function fmt(v) {
  return `${v.toFixed(2)}:1`;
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

async function measureWithPlaywright(pw) {
  const edgePath = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  const launchOpts = fs.existsSync(edgePath) ? { executablePath: edgePath } : {};
  const browser = await pw.chromium.launch({ headless: true, ...launchOpts });
  const results = {};
  try {
    for (const theme of ['light', 'dark']) {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await ctx.addInitScript((t) => localStorage.setItem('shifa_theme', t), theme);
      const page = await ctx.newPage();
      await page.goto(`${APP_URL}/design`, { waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForFunction(
        () => document.body.textContent.includes('Badges et statuts'),
        null,
        { timeout: 30000 }
      );
      await page.waitForTimeout(800);
      results[theme] = await page.evaluate((labels) => {
        const out = {};
        const badges = [...document.querySelectorAll('span')].filter(
          (el) => el.classList.contains('rounded-full') && el.classList.contains('inline-flex')
        );
        for (const label of labels) {
          const el =
            badges.find((b) => b.textContent.trim() === label) ??
            badges.find((b) => b.textContent.trim().startsWith(label));
          if (!el) {
            out[label] = null;
            continue;
          }
          const cs = getComputedStyle(el);
          out[label] = { color: cs.color, backgroundColor: cs.backgroundColor };
        }
        return out;
      }, [...VARIANTS.map((v) => v.match), ...STATUSES]);
      await ctx.close();
    }
  } finally {
    await browser.close();
  }
  return results;
}

function resolveColor(token, colors, cssVars, theme) {
  // token like 'success-softdark', 'primary-ring', 'inksecondary', 'teal-200'
  const parts = token.split('-');
  let value;
  if (colors[parts[0]] !== undefined && parts.length > 1 && typeof colors[parts[0]] === 'object') {
    value = colors[parts[0]][parts.slice(1).join('-')];
  } else {
    value = colors[token];
  }
  if (value !== null && typeof value === 'object') value = value.DEFAULT;
  if (value === undefined) {
    const palette = { teal: { 200: '#99f6e4' } };
    value = palette[parts[0]]?.[parts[1]];
  }
  if (value === undefined) return null;
  if (value.startsWith('#')) return hexToRgb(value);
  const varMatch = /var\(--([a-z-]+)\)/.exec(value);
  if (varMatch) {
    const triple = cssVars[theme][varMatch[1]];
    if (triple) return triple.split(/\s+/).map(Number);
  }
  return null;
}

async function measureWithTokens() {
  const config = (await import(pathToFileURL(path.join(FRONTEND, 'tailwind.config.js')).href)).default;
  const colors = config.theme.extend.colors;
  const cssSrc = fs.readFileSync(path.join(FRONTEND, 'src/index.css'), 'utf8');
  const parseVars = (selector) => {
    const vars = {};
    const block = new RegExp(`${selector} \\{([^}]+)\\}`).exec(cssSrc)?.[1] ?? '';
    for (const m of block.matchAll(/(--[\w-]+):\s*([^;]+);/g)) vars[m[1].slice(2)] = m[2].trim();
    return vars;
  };
  const cssVars = { light: parseVars(':root'), dark: parseVars('\\.dark') };

  const badgeSrc = fs.readFileSync(path.join(FRONTEND, 'src/components/ui/Badge.jsx'), 'utf8');
  const block = /const VARIANTS = \{([\s\S]*?)\};/.exec(badgeSrc)?.[1] ?? '';
  const variants = {};
  for (const m of block.matchAll(/(\w+):\s*'([^']+)'/g)) variants[m[1]] = m[2].split(/\s+/);

  const results = { light: {}, dark: {} };
  const variantToLabel = { teal: 'Primaire', slate: 'Neutre', green: 'Succès', amber: 'Attention', orange: 'Sable', red: 'Danger', sky: 'Info' };
  for (const [name, classes] of Object.entries(variants)) {
    const label = variantToLabel[name] ?? name;
    for (const theme of ['light', 'dark']) {
      const pick = (kind) => {
        const darkCls = classes.find((c) => c.startsWith(`dark:${kind}-`));
        const plain = classes.find((c) => c.startsWith(`${kind}-`));
        const chosen = theme === 'dark' && darkCls ? darkCls : plain;
        return chosen ? resolveColor(chosen.replace(/^(dark:)?[a-z]+-/, ''), colors, cssVars, theme) : null;
      };
      results[theme][label] = { colorRgb: pick('text'), bgRgb: pick('bg') };
    }
  }
  return results;
}

const pw = await loadPlaywright();
let measured;
let modeLabel;
if (pw?.chromium) {
  modeLabel = `Playwright rendering ${APP_URL}/design`;
  const raw = await measureWithPlaywright(pw);
  measured = {};
  for (const theme of ['light', 'dark']) {
    measured[theme] = {};
    for (const [label, v] of Object.entries(raw[theme])) {
      measured[theme][label] = v ? { colorRgb: parseRgb(v.color), bgRgb: parseRgb(v.backgroundColor) } : null;
    }
  }
} else {
  modeLabel = 'token computation (tailwind.config.js + Badge.jsx + index.css)';
  measured = await measureWithTokens();
}

console.log(`Badge contrast report — mode: ${modeLabel}`);
console.log(`WCAG AA threshold: >= ${MIN_RATIO}:1\n`);

let failures = 0;
function check(label) {
  const l = measured.light[label];
  const d = measured.dark[label];
  const lr = l?.colorRgb && l?.bgRgb ? ratioOf(l.colorRgb, l.bgRgb) : null;
  const dr = d?.colorRgb && d?.bgRgb ? ratioOf(d.colorRgb, d.bgRgb) : null;
  const ok = lr !== null && dr !== null && lr >= MIN_RATIO && dr >= MIN_RATIO;
  if (!ok) failures++;
  console.log(
    `${ok ? 'PASS' : 'FAIL'}  ${label.padEnd(28)} light ${lr === null ? 'n/a' : fmt(lr)}   dark ${dr === null ? 'n/a' : fmt(dr)}`
  );
}

console.log('— Variants —');
for (const v of VARIANTS) check(v.match);
console.log('\n— Statuses (RDV + paiement) —');
for (const s of STATUSES) {
  // Statuses reuse variant colors; in token mode they map to the same
  // variant measurements (labels differ), in Playwright mode they are
  // measured on their own badge elements.
  if (measured.light[s]) check(s);
  else {
    const variantLabel = { 'En attente': 'Attention', Confirmé: 'Primaire', Terminé: 'Neutre', Annulé: 'Danger', Absent: 'Sable', Payé: 'Succès', Partiel: 'Attention', Impayé: 'Danger' }[s];
    measured.light[s] = measured.light[variantLabel];
    measured.dark[s] = measured.dark[variantLabel];
    check(s);
  }
}

console.log('\n— Booking selected specialty card (step 1) —');
if (pw?.chromium) {
  // Selected/focused specialty card on /patient/rendez-vous/nouveau:
  // brand-tinted background + brand border + ink text (never light text on
  // a light fill), in BOTH themes. Text and icon must reach AA vs the card
  // background; the border must reach 3:1 vs the page background.
  const API_URL = process.env.API_URL ?? 'http://localhost:3000/api';
  let bookingMeasured = null;
  try {
    const loginRes = await fetch(`${API_URL}/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'patient1@test.ma', password: 'Test1234!' }),
    });
    const loginJson = await loginRes.json();
    if (loginJson?.data?.token) {
      const edgePath = process.env.EDGE_PATH ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
      const launchOpts = fs.existsSync(edgePath) ? { executablePath: edgePath } : {};
      const browser = await pw.chromium.launch({ headless: true, ...launchOpts });
      bookingMeasured = {};
      try {
        for (const theme of ['light', 'dark']) {
          const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
          await ctx.addInitScript(
            (s) => {
              try {
                localStorage.setItem('shifa_token', s.token);
                localStorage.setItem('shifa_user', JSON.stringify(s.user));
                localStorage.setItem('shifa_theme', s.theme);
              } catch { /* about:blank */ }
            },
            { token: loginJson.data.token, user: loginJson.data.user, theme }
          );
          const page = await ctx.newPage();
          await page.goto(`${APP_URL}/patient/rendez-vous/nouveau`, { waitUntil: 'domcontentloaded', timeout: 60000 });
          await page.waitForSelector('[role="radio"]:not([disabled])', { timeout: 30000 });
          await page.locator('[role="radio"]:not([disabled])').first().focus();
          await page.keyboard.press('ArrowDown');
          await page.keyboard.press('ArrowUp');
          await page.waitForTimeout(300);
          bookingMeasured[theme] = await page.evaluate(() => {
            const card = document.activeElement?.closest?.('[role="radio"]') ?? document.querySelector('[role="radio"]');
            if (!card) return null;
            const cs = getComputedStyle(card);
            const nameEl = [...card.querySelectorAll('span')].find((s) => String(s.className).includes('font-semibold'));
            const iconEl = card.querySelector('svg');
            return {
              text: nameEl ? getComputedStyle(nameEl).color : cs.color,
              icon: iconEl ? getComputedStyle(iconEl).color : cs.color,
              bg: cs.backgroundColor,
              border: cs.borderColor,
              pageBg: getComputedStyle(document.body).backgroundColor,
            };
          });
          await ctx.close();
        }
      } finally {
        await browser.close();
      }
    }
  } catch {
    bookingMeasured = null;
  }
  if (!bookingMeasured?.light || !bookingMeasured?.dark) {
    console.log('SKIP  booking selected card (backend/booking indisponible)');
  } else {
    for (const theme of ['light', 'dark']) {
      const m = bookingMeasured[theme];
      const textRatio = ratioOf(parseRgb(m.text), parseRgb(m.bg));
      const iconRatio = ratioOf(parseRgb(m.icon), parseRgb(m.bg));
      const borderRatio = ratioOf(parseRgb(m.border), parseRgb(m.pageBg));
      const ok = textRatio >= MIN_RATIO && iconRatio >= MIN_RATIO && borderRatio >= 3;
      if (!ok) failures++;
      console.log(
        `${ok ? 'PASS' : 'FAIL'}  booking selected card (${theme}) text ${fmt(textRatio)}  icon ${fmt(iconRatio)}  border ${fmt(borderRatio)}`
      );
    }
  }
} else {
  console.log('SKIP  booking selected card (mode tokens, pas de rendu)');
}

console.log(failures === 0 ? '\nALL PASS' : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
