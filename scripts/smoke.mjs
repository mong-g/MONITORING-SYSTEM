import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const base = process.env.SMOKE_URL || 'http://127.0.0.1:3000';
const loginPage = await fetch(base + '/login');
const policy = loginPage.headers.get('content-security-policy') || '';
const scriptPolicy = policy.split(';').find((part) => part.trim().startsWith('script-src')) || '';
assert.match(scriptPolicy, /'nonce-[A-Za-z0-9+/=]+'/);
assert.match(scriptPolicy, /'strict-dynamic'/);
assert(!scriptPolicy.includes('unsafe-inline'));
if (process.env.SMOKE_PRODUCTION === 'true') assert(!scriptPolicy.includes('unsafe-eval'));
assert.match(loginPage.headers.get('permissions-policy') || '', /camera=\(\)/);
assert.equal(loginPage.headers.get('x-powered-by'), null);
const nonce = scriptPolicy.match(/'nonce-([^']+)'/)[1];
const html = await loginPage.text();
assert(html.includes(`nonce="${nonce}"`), 'Framework scripts must carry the response CSP nonce.');
assert(html.includes('Developed by Elijah Ortega'));
const secondPolicy = (await fetch(base + '/login')).headers.get('content-security-policy');
assert.notEqual(policy, secondPolicy, 'Each response must have a fresh nonce.');
const credentials = readFileSync('.local/demo-credentials.txt', 'utf8')
  .split(/\r?\n/)
  .map((l) => l.trim().split(/\s+/))
  .filter((l) => l.length === 3);
const find = (email) => {
  const c = credentials.find((c) => c[1] === email);
  assert(c, 'Seed local demonstration accounts first.');
  return c;
};
const post = (path, data, cookie, origin = base) =>
  fetch(base + path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(data),
    redirect: 'manual',
  });
async function signIn(email) {
  const [, , password] = find(email),
    r = await post('/api/auth/login', { email, password });
  assert.equal(r.status, 200, await r.clone().text());
  const cookie = r.headers.get('set-cookie').split(';')[0];
  assert.match(r.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(r.headers.get('set-cookie'), /SameSite=strict/i);
  return cookie;
}
const unauthenticated = await fetch(base + '/api/data');
assert.equal(unauthenticated.status, 401);
assert.match(unauthenticated.headers.get('cache-control') || '', /no-store/);
assert.equal(
  (await post('/api/auth/login', { email: 'x', password: 'x' }, null, 'https://other.example'))
    .status,
  403,
);
const concierge = await signIn('concierge@onyx');
let response = await fetch(base + '/api/data', { headers: { Cookie: concierge } }),
  data = await response.json();
assert.equal(response.status, 200);
const conciergeEmployeeIds = data.rows.map((r) => r.id).sort();
assert(!data.leaves && !data.employees && !data.audit);
assert(data.rows.every((r) => !('email' in r) && !('contact' in r)));
assert.equal(
  (await post('/api/action', { action: 'department.save', data: { name: 'Forbidden' } }, concierge))
    .status,
  403,
);
const direct = await fetch(base + '/admin/dashboard', {
  headers: { Cookie: concierge },
  redirect: 'manual',
});
assert.equal(direct.status, 307);
assert(direct.headers.get('location').includes('/concierge/dashboard'));
const admin = await signIn('admin@onyx');
assert.equal(
  (await post('/api/action', { action: 'schedule.delete', data: { id: { bad: true } } }, admin))
    .status,
  400,
);
assert.equal(
  (await post('/api/action', { action: 'schedule.delete', data: {} }, admin)).status,
  400,
);
const malformed = await fetch(base + '/api/action', {
  method: 'POST',
  headers: { Origin: base, 'Content-Type': 'application/json', Cookie: admin },
  body: 'not json',
});
assert.equal(malformed.status, 400);
const oversized = await fetch(base + '/api/action', {
  method: 'POST',
  headers: { Origin: base, 'Content-Type': 'application/json', Cookie: admin },
  body: JSON.stringify({ text: 'é'.repeat(11000) }),
});
assert.equal(oversized.status, 413);
data = await (await fetch(base + '/api/data', { headers: { Cookie: admin } })).json();
assert.deepEqual(
  data.employees
    .filter((e) => e.active)
    .map((e) => e.id)
    .sort(),
  conciergeEmployeeIds,
);
assert(Array.isArray(data.schedules));
assert(Array.isArray(data.leaves));
response = await fetch(base + '/api/storage', { headers: { Cookie: concierge } });
assert.equal(response.status, 403);
response = await fetch(base + '/api/storage', { headers: { Cookie: admin } });
assert.equal(response.status, 200);
const storage = await response.json();
assert(storage.bytes > 0);
assert.equal(storage.threshold_percent, 80);
assert(storage.months >= 3);
await post('/api/auth/logout', {}, concierge);
assert.equal((await fetch(base + '/api/data', { headers: { Cookie: concierge } })).status, 401);
await post('/api/auth/logout', {}, admin);
console.log(
  'HTTP checks passed: nonce-based CSP and script markup, security headers, watermark, request limits, authentication, cookie flags, CSRF protection, role restrictions, data privacy, redirects, storage permissions, and session revocation.',
);
