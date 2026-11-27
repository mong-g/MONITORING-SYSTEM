import { configureTestDatabase } from './database-fixture.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
await configureTestDatabase('security');
const { run, one, hashPassword, verifyPassword, tokenHash } = await import('../src/lib/db.ts');
const { login, sessionUser, changePassword } = await import('../src/lib/accounts.ts');
const { readJsonRequest } = await import('../src/lib/request-security.ts');
const { mutate } = await import('../src/lib/service.ts');
const { readApiResponse } = await import('../src/lib/client-api.ts');
const now = Date.parse('2026-11-25T00:00:00Z');
async function account() {
  const id = randomUUID(),
    email = id + '@test.example',
    password = 'Original test password';
  await run(
    'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
    id,
    email,
    hashPassword(password),
    'admin',
    null,
    'Security Tester',
  );
  return { id, email, password };
}
test('login throttles repeated failures with normalized account identifiers and resets after the window', async () => {
  const u = await account();
  for (let i = 0; i < 6; i++)
    await assert.rejects(
      async () => await login(' ' + u.email.toUpperCase() + ' ', 'wrong', now),
      /incorrect/,
    );
  await assert.rejects(
    async () => await login(u.email, u.password, now),
    (e: any) => e.status === 429,
  );
  assert((await login(u.email, u.password, now + 15 * 60000 + 1)).token);
});
test('sessions are hashed, expire, and reject disabled users and employees', async () => {
  const u = await account(),
    { token } = await login(u.email, u.password, now);
  assert.equal(
    (await one('SELECT token_hash FROM sessions WHERE user_id=?', u.id)).token_hash,
    tokenHash(token),
  );
  assert.equal((await sessionUser(token, new Date(now))).id, u.id);
  assert.equal(await sessionUser(token, new Date(now + 8 * 3600000)), null);
  assert.equal(await sessionUser('invalid-token', new Date(now)), null);
  await run('UPDATE users SET active=0 WHERE id=?', u.id);
  assert.equal(await sessionUser(token, new Date(now)), null);
  await assert.rejects(async () => await login(u.email, u.password, now), /incorrect/);
  await run('UPDATE users SET active=1 WHERE id=?', u.id);
  const dep = randomUUID(),
    employee = randomUUID();
  await run('INSERT INTO departments VALUES(?,?,1)', dep, 'Security Department');
  await run(
    'INSERT INTO employees VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    employee,
    'SEC-001',
    'Security',
    'Tester',
    dep,
    'Tester',
    'employee@test.example',
    '',
    '2026-01-01',
    0,
    new Date(now).toISOString(),
  );
  await run('UPDATE users SET employee_id=? WHERE id=?', employee, u.id);
  assert.equal(await sessionUser(token, new Date(now)), null);
  await assert.rejects(async () => await login(u.email, u.password, now), /incorrect/);
});
test('password changes rotate the session, revoke old sessions, and record an audit without credentials', async () => {
  const u = await account(),
    a = await login(u.email, u.password, now),
    b = await login(u.email, u.password, now);
  const replacement = await changePassword(u.id, u.password, 'New secure test password', now);
  assert.equal(await sessionUser(a.token, new Date(now)), null);
  assert.equal(await sessionUser(b.token, new Date(now)), null);
  assert.equal((await sessionUser(replacement, new Date(now))).id, u.id);
  assert(
    verifyPassword(
      'New secure test password',
      (await one('SELECT password_hash FROM users WHERE id=?', u.id)).password_hash,
    ),
  );
  const audit = await one(
    "SELECT * FROM audit_logs WHERE user_id=? AND action='account.password_changed'",
    u.id,
  );
  assert(audit);
  assert(!JSON.stringify(audit).includes(u.password));
  assert(!JSON.stringify(audit).includes('New secure test password'));
  assert.equal(audit.after_value, null);
  await assert.rejects(async () => await login(u.email, u.password, now), /incorrect/);
});
test('password-change attempts are throttled and cannot modify credentials on failure', async () => {
  const u = await account();
  for (let i = 0; i < 6; i++)
    await assert.rejects(
      async () => await changePassword(u.id, 'wrong', 'Replacement test password', now),
      /incorrect/,
    );
  await assert.rejects(
    async () => await changePassword(u.id, u.password, 'Replacement test password', now),
    (e: any) => e.status === 429,
  );
  assert(
    verifyPassword(
      u.password,
      (await one('SELECT password_hash FROM users WHERE id=?', u.id)).password_hash,
    ),
  );
  assert(await changePassword(u.id, u.password, 'Replacement test password', now + 15 * 60000 + 1));
  assert.equal(verifyPassword('password', 'malformed'), false);
});
function request(body: string, headers: Record<string, string> = {}) {
  return new Request('http://localhost:3000/api/action', {
    method: 'POST',
    headers: {
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      'content-type': 'application/json',
      ...headers,
    },
    body,
  });
}
test('request parsing rejects cross-site, invalid media types and JSON, and limits bytes before parsing', async () => {
  assert.deepEqual(await readJsonRequest(request('{"action":"settings.save"}')), {
    action: 'settings.save',
  });
  const invalidHeaders: Record<string, string>[] = [
    { origin: 'https://evil.example' },
    { 'sec-fetch-site': 'cross-site' },
    { origin: 'null' },
    { origin: 'http://localhost:3000/path' },
  ];
  for (const headers of invalidHeaders)
    await assert.rejects(readJsonRequest(request('{}', headers)), (e: any) => e.status === 403);
  await assert.rejects(
    readJsonRequest(request('{}', { 'content-type': 'application/jsonp' })),
    (e: any) => e.status === 415,
  );
  for (const body of ['oops', '[]', 'null'])
    await assert.rejects(readJsonRequest(request(body)), /Invalid/);
  await assert.rejects(
    readJsonRequest(request(JSON.stringify({ text: 'é'.repeat(11000) }))),
    (e: any) => e.status === 413,
  );
  const previous = process.env.APP_ORIGIN;
  try {
    process.env.APP_ORIGIN = 'https://staffconnect.example.com';
    await assert.rejects(readJsonRequest(request('{}')), (e: any) => e.status === 403);
    assert.deepEqual(
      await readJsonRequest(request('{}', { origin: 'https://staffconnect.example.com' })),
      {},
    );
  } finally {
    if (previous === undefined) delete process.env.APP_ORIGIN;
    else process.env.APP_ORIGIN = previous;
  }
});
test('invalid record selectors are rejected before database binding and protected actions check roles first', async () => {
  const u = { ...(await account()), role: 'admin' };
  for (const data of [{}, { id: {} }, { id: [] }, { id: '' }, { id: 4 }])
    await assert.rejects(
      async () => await mutate(u, 'schedule.delete', data),
      (e: any) => e.status === 400,
    );
  await assert.rejects(
    async () => await mutate({ ...u, role: 'monitor' }, 'schedule.delete', {}),
    (e: any) => e.status === 403,
  );
});
test('non-JSON and failed API responses cannot be displayed as successful empty history', async () => {
  await assert.rejects(
    readApiResponse(new Response('<html>Error</html>', { status: 502 })),
    /unreadable response/,
  );
  await assert.rejects(
    readApiResponse(Response.json({ error: 'Please sign in' }, { status: 401 })),
    /Please sign in/,
  );
  assert.deepEqual(await readApiResponse(Response.json({ rows: [] })), { rows: [] });
});
