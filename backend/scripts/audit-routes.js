// Audits every registered route: method, path, middleware chain.
// Flags any route WITHOUT authenticate, except the public whitelist:
//   GET / , GET /api/health*, POST /api/auth/login, POST /api/auth/register
// Usage: npm run audit:routes   (exit code 1 if a problem is found)
import app from '../src/app.js';

const WHITELIST = [
  (method, path) => method === 'GET' && path === '/',
  (method, path) => path.startsWith('/api/health'),
  (method, path) => method === 'POST' && path === '/api/auth/login',
  (method, path) => method === 'POST' && path === '/api/auth/register',
];

function joinPaths(base, layerPath) {
  const a = (base ?? '').replace(/\/$/, '');
  const b = (layerPath ?? '').startsWith('/') ? layerPath : `/${layerPath ?? ''}`;
  return (a + b).replace(/\/{2,}/g, '/') || '/';
}

// Express 4 stores mount paths in layer.regexp (e.g. /^\/api\/auth\/?(?=\/|$)/i).
function regexpToPath(regexp) {
  if (!regexp) return '';
  let source = regexp.source.replace(/^\^/, '');
  const lookahead = source.indexOf('(?=');
  if (lookahead >= 0) source = source.slice(0, lookahead);
  source = source
    .replace(/\\\/\?\$$/, '')
    .replace(/\\\/\?$/, '')
    .replace(/\/\?$/, '')
    .replace(/\\(.)/g, '$1')
    .replace(/\((?:[^)]*)\)/g, '');
  if (source.length > 1) source = source.replace(/\/$/, '');
  return source;
}

function layerMountPath(layer) {
  if (typeof layer.path === 'string' && layer.path) return layer.path;
  return regexpToPath(layer.regexp);
}

const routes = [];

function walk(stack, basePath, inherited = []) {
  const localInherited = [...inherited];
  for (const layer of stack ?? []) {
    if (layer.route) {
      const methods = Object.keys(layer.route.methods)
        .filter((m) => m !== '_all')
        .map((m) => m.toUpperCase());
      const own = (layer.route.stack ?? []).map((entry) => entry.handle?.name || '(anonyme)');
      const middlewares = [...localInherited, ...own];
      for (const method of methods) {
        routes.push({ method, path: joinPaths(basePath, layer.route.path), middlewares });
      }
    } else if (layer.name === 'router' && layer.handle?.stack) {
      walk(layer.handle.stack, joinPaths(basePath, layerMountPath(layer)), localInherited);
    } else if (typeof layer.handle === 'function') {
      // Router-level middleware (e.g. router.use(authenticate, authorize('admin')))
      localInherited.push(layer.handle.name || '(anonyme)');
    }
  }
}

walk(app._router?.stack, '');

const problems = [];
console.log('=== Routes enregistrées ===\n');
for (const route of routes) {
  const hasAuth = route.middlewares.some((n) => /authenticate/.test(n));
  const whitelisted = WHITELIST.some((fn) => fn(route.method, route.path));
  const flag = !hasAuth && !whitelisted ? '  <-- SANS authenticate' : '';
  if (flag) problems.push(route);
  console.log(`${route.method.padEnd(6)} ${route.path.padEnd(48)} ${route.middlewares.join(' → ')}${flag}`);
}

console.log(`\nTotal routes: ${routes.length}`);
if (problems.length > 0) {
  console.error(`\n${problems.length} route(s) sans authenticate (hors whitelist) :`);
  for (const p of problems) console.error(`  - ${p.method} ${p.path}`);
  process.exit(1);
}
console.log('Audit OK: toutes les routes (hors whitelist publique) passent par authenticate.');
process.exit(0);
