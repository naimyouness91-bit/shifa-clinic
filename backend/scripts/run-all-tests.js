// Runs the full backend test battery:
//   db:init -> seed -> (fresh server per suite on :3100) -> all test-*.ps1
// Refuses to run in production. Exits non-zero if any suite fails.
import { spawn, spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.env.NODE_ENV === 'production') {
  console.error('REFUSED: test:all resets the database and must not run in production.');
  process.exit(1);
}

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEST_PORT = 3100;
const BASE_ENV = { ...process.env, NODE_ENV: 'development' };

// Pin the test server's timezone to the Windows/MySQL (SYSTEM) offset.
// On this machine Windows reports UTC+0 while Node's ICU resolves
// Africa/Casablanca (UTC+1): for one hour a day the backend's "today"
// would be a day ahead of PowerShell/MySQL and date-sensitive assertions
// ("aujourd'hui", agendas) would fail spuriously. Whole-hour offsets map
// to Etc/GMT±N; fractional offsets leave TZ untouched.
function windowsTzForTestServer() {
  try {
    const res = spawnSync(
      'powershell.exe',
      ['-Command', '[System.TimeZoneInfo]::Local.GetUtcOffset((Get-Date)).TotalHours'],
      { encoding: 'utf8', timeout: 15000 }
    );
    const hours = Number(String(res.stdout ?? '').trim());
    if (!Number.isInteger(hours) || hours < -12 || hours > 14) return null;
    if (hours === 0) return 'Etc/GMT';
    return `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}`;
  } catch {
    return null;
  }
}
const TEST_SERVER_TZ = windowsTzForTestServer();
if (TEST_SERVER_TZ) {
  console.log(`Test server TZ pinned to ${TEST_SERVER_TZ} (Windows/MySQL offset).`);
}
const SERVER_ENV = TEST_SERVER_TZ
  ? { ...BASE_ENV, TZ: TEST_SERVER_TZ }
  : BASE_ENV;

const SUITES = [
  { name: 'auth', file: 'test-auth.ps1' },
  { name: 'admin', file: 'test-admin.ps1' },
  { name: 'patients', file: 'test-patients.ps1' },
  { name: 'rendez-vous', file: 'test-rendez-vous.ps1' },
  { name: 'consultations', file: 'test-consultations.ps1' },
  { name: 'paiements-stats', file: 'test-paiements-stats.ps1' },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function runNodeScript(script) {
  console.log(`\n===== ${script} =====`);
  const res = spawnSync(process.execPath, [script], {
    cwd: ROOT,
    env: BASE_ENV,
    stdio: 'inherit',
  });
  if (res.status !== 0) {
    throw new Error(`${script} a échoué (code ${res.status})`);
  }
}

async function startServer() {
  const child = spawn(process.execPath, ['src/index.js'], {
    cwd: ROOT,
    env: { ...SERVER_ENV, PORT: String(TEST_PORT) },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', () => {});
  child.stderr.on('data', () => {});
  for (let i = 0; i < 40; i++) {
    try {
      const res = await fetch(`http://localhost:${TEST_PORT}/api/health`);
      if (res.ok) return child;
    } catch { /* not up yet */ }
    await sleep(500);
  }
  child.kill();
  throw new Error('Le serveur de test ne démarre pas sur le port ' + TEST_PORT);
}

async function stopServer(child) {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await Promise.race([
    new Promise((r) => child.once('exit', r)),
    sleep(3000).then(() => child.kill('SIGKILL')),
  ]);
  await sleep(300);
}

function parseSummary(output) {
  const match = output.match(/SUMMARY:\s*PASS=(\d+)\s+FAIL=(\d+)/);
  if (match) return { pass: Number(match[1]), fail: Number(match[2]) };
  return { pass: 0, fail: 1 };
}

async function main() {
  const results = [];

  for (const suite of SUITES) {
    // Fresh DB per suite: suites were designed to run standalone on a
    // clean seed (fixed slots/fixtures would collide between suites).
    console.log(`\n===== RESET DB (db:init + seed) avant ${suite.name} =====`);
    runNodeScript('scripts/init-db.js');
    runNodeScript('scripts/seed.js');

    console.log(`\n===== SUITE ${suite.name} (${suite.file}) =====`);
    const server = await startServer();
    let pass = 0;
    let fail = 1;
    try {
      const res = spawnSync(
        'powershell.exe',
        ['-ExecutionPolicy', 'Bypass', '-File', `scripts/${suite.file}`],
        {
          cwd: ROOT,
          env: { ...BASE_ENV, TEST_API_URL: `http://localhost:${TEST_PORT}/api` },
          encoding: 'utf8',
          maxBuffer: 32 * 1024 * 1024,
        }
      );
      const output = `${res.stdout ?? ''}\n${res.stderr ?? ''}`;
      process.stdout.write(output);
      ({ pass, fail } = parseSummary(output));
      if (res.status !== 0 && fail === 0) fail = 1;
    } finally {
      await stopServer(server);
    }
    results.push({ name: suite.name, pass, fail });
  }

  console.log('\n================ TEST SUMMARY ================');
  console.log('Suite                 PASS    FAIL');
  console.log('------------------------------------------');
  let totalPass = 0;
  let totalFail = 0;
  for (const r of results) {
    console.log(`${r.name.padEnd(22)} ${String(r.pass).padEnd(7)} ${r.fail}`);
    totalPass += r.pass;
    totalFail += r.fail;
  }
  console.log('------------------------------------------');
  console.log(`${'TOTAL'.padEnd(22)} ${String(totalPass).padEnd(7)} ${totalFail}`);
  console.log('==============================================');

  if (totalFail > 0) {
    process.exit(1);
  }
  console.log('ALL SUITES PASSED');
}

main().catch((error) => {
  console.error('test:all FAILED:', error.message);
  process.exit(1);
});
