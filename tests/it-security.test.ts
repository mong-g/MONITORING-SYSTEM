import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { configureTestDatabase } from './database-fixture.ts';
await configureTestDatabase('it-security');
const { all, one, run, hashPassword, verifyPassword, tokenHash } = await import('../src/lib/db.ts');
const { login, changePassword, sessionUser } = await import('../src/lib/accounts.ts');
const { mutate, snapshot } = await import('../src/lib/service.ts');
const users: any[] = [];
for (const role of ['it', 'admin', 'concierge', 'monitor']) {
  const user = {
    id: randomUUID(),
    email: role + '@it-security.test',
    role,
    name: role,
    employee_id: null,
    must_change: 0,
  };
  await run(
    'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
    user.id,
    user.email,
    hashPassword('Original password'),
    role,
    null,
    user.name,
  );
  users.push(user);
}
const it = users[0];

test('only IT can change its own password, with no minimum length, composition or reuse rule', async () => {
  for (const user of users.slice(1))
    await assert.rejects(
      changePassword(user.id, 'Original password', 'x'),
      (e: any) => e.status === 403,
    );
  const previous = await login(it.email, 'Original password');
  await changePassword(it.id, 'Original password', 'x');
  assert.equal(await sessionUser(previous.token), null);
  assert((await login(it.email, 'x')).token);
  await changePassword(it.id, 'x', 'x');
  await assert.rejects(changePassword(it.id, 'x', ''), /nonblank/);
  await assert.rejects(changePassword(it.id, 'x', '   '), /nonblank/);
});

test('IT sets passwords for every other role, revokes target sessions and records no password in audit', async () => {
  for (const user of users.slice(1)) {
    const previous = await login(user.email, 'Original password');
    for (const unauthorized of users.slice(1))
      await assert.rejects(
        mutate(unauthorized, 'account.password.set', { id: user.id, password: 'q' }),
        (e: any) => e.status === 403,
      );
    await mutate(it, 'account.password.set', { id: user.id, password: 'q' });
    const stored = await one('SELECT password_hash,must_change FROM users WHERE id=?', user.id);
    assert(verifyPassword('q', stored.password_hash));
    assert.equal(stored.must_change, 0);
    assert.equal(await sessionUser(previous.token), null);
    assert((await login(user.email, 'q')).token);
  }
  const audit = await all(
    "SELECT before_value,after_value,reason FROM audit_logs WHERE action='account.password_reset'",
  );
  assert.equal(audit.length, 3);
  assert(
    audit.every(
      (a) => a.before_value === null && a.after_value === null && a.reason === 'Password set by IT',
    ),
  );
  await assert.rejects(
    mutate(it, 'account.password.set', { id: it.id, password: 'x' }),
    /Change password/,
  );
  await assert.rejects(
    mutate(it, 'account.password.set', { id: users[1].id, password: '' }),
    /nonblank/,
  );
});

test('IT retains read-only schedule access and gets only safe account-management fields', async () => {
  const view = await snapshot(it);
  assert.equal(view.accounts.length, 4);
  assert(!JSON.stringify(view).includes('password_hash'));
  assert(!view.employees && !view.leaves && !view.audit && !view.retention_settings);
  for (const action of ['schedule.save', 'schedule.delete', 'employee.save', 'settings.save'])
    await assert.rejects(mutate(it, action, {}), (e: any) => e.status === 403);
  for (const user of users.slice(1)) assert.equal((await snapshot(user)).accounts, undefined);
});

test('only IT removes departments, with active employee protection and retained history', async () => {
  const department = randomUUID();
  await run('INSERT INTO departments VALUES(?,?,1)', department, 'Department removal test');
  for (const user of users.slice(1)) {
    await assert.rejects(
      mutate(user, 'department.delete', { id: department }),
      (e: any) => e.status === 403,
    );
    await assert.rejects(
      mutate(user, 'department.save', {
        id: department,
        name: 'Changed Department',
        active: false,
      }),
      (e: any) => e.status === 403,
    );
  }
  const employee = randomUUID();
  await run(
    'INSERT INTO employees VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    employee,
    'IT-DELETE',
    'Test',
    'Employee',
    department,
    'Staff',
    'protected@it-security.test',
    '',
    '2026-01-01',
    1,
    new Date().toISOString(),
  );
  await assert.rejects(mutate(it, 'department.delete', { id: department }), /active employees/);
  await run('UPDATE employees SET active=0 WHERE id=?', employee);
  await mutate(it, 'department.delete', { id: department });
  assert.equal((await one('SELECT active FROM departments WHERE id=?', department)).active, 0);
  assert(await one('SELECT id FROM employees WHERE id=?', employee));
  assert(
    await one(
      "SELECT id FROM audit_logs WHERE action='department.removed' AND target_id=?",
      department,
    ),
  );
});

test('only IT changes login names; renaming preserves passwords and roles and revokes sessions', async () => {
  const target = users[1];
  const original = await one('SELECT * FROM users WHERE id=?', target.id);
  const session = await login(original.email, 'q');
  for (const user of users.slice(1))
    await assert.rejects(
      mutate(user, 'account.login.set', { id: target.id, login_name: 'new-admin' }),
      (e: any) => e.status === 403,
    );
  await mutate(it, 'account.login.set', { id: target.id, login_name: 'Admin.Team' });
  const changed = await one('SELECT * FROM users WHERE id=?', target.id);
  assert.equal(changed.email, 'admin.team');
  assert.equal(changed.password_hash, original.password_hash);
  assert.equal(changed.role, original.role);
  assert.equal(changed.active, original.active);
  assert.equal(await sessionUser(session.token), null);
  await assert.rejects(login(original.email, 'q'), /incorrect/);
  assert.equal((await login('ADMIN.TEAM', 'q')).user.id, target.id);
  await assert.rejects(
    mutate(it, 'account.login.set', { id: users[2].id, login_name: 'ADMIN.TEAM' }),
    (e: any) => e.status === 409,
  );
  for (const invalid of ['', 'two words', '\u0000name', 'a'.repeat(201)])
    await assert.rejects(mutate(it, 'account.login.set', { id: target.id, login_name: invalid }));
  assert.equal((await one('SELECT email FROM users WHERE id=?', target.id)).email, 'admin.team');
  const selfSession = await login(it.email, 'x');
  await mutate(it, 'account.login.set', { id: it.id, login_name: 'it.owner' });
  assert.equal(await sessionUser(selfSession.token), null);
  assert.equal((await login('it.owner', 'x')).user.role, 'it');
  const log = await one(
    "SELECT after_value FROM audit_logs WHERE action='account.login_updated' AND target_id=?",
    it.id,
  );
  assert.equal(JSON.parse(log.after_value).login_name, 'it.owner');
});

test('editing a staff profile does not create a login or alter department accounts', async () => {
  const department = randomUUID();
  await run('INSERT INTO departments VALUES(?,?,1)', department, 'Login profile test');
  const record = {
    code: '10000001',
    first_name: 'Profile',
    last_name: 'Employee',
    department_id: department,
    position: 'Staff',
    email: 'profile@it-security.test',
    hired_on: '2026-01-01',
  };
  const accountBefore = await one('SELECT * FROM users WHERE id=?', it.id);
  const created = await mutate(users[1], 'employee.save', record);
  const employee = await one('SELECT * FROM employees WHERE code=?', record.code);
  assert.equal(await one('SELECT id FROM users WHERE employee_id=?', employee.id), undefined);
  assert.equal(created.temporary_password, undefined);
  await mutate(users[1], 'employee.save', {
    ...record,
    id: employee.id,
    email: 'updated@it-security.test',
  });
  assert.deepEqual(await one('SELECT * FROM users WHERE id=?', it.id), accountBefore);
  assert.equal(
    (await one('SELECT email FROM employees WHERE id=?', employee.id)).email,
    'updated@it-security.test',
  );
});

test('legacy employee credentials and sessions cannot sign in or appear in IT account management', async () => {
  const department = await one('SELECT id FROM departments WHERE active=1 LIMIT 1');
  await mutate(users[1], 'employee.save', {
    code: '00001234',
    first_name: 'Legacy',
    last_name: 'Staff',
    email: 'legacy-staff@example.test',
    department_id: department.id,
    position: 'Staff',
    hired_on: '2026-01-01',
  });
  const employee = await one("SELECT * FROM employees WHERE code='00001234'");
  const id = randomUUID(),
    token = 'b'.repeat(43),
    password = 'Legacy fixture password';
  await run(
    'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
    id,
    employee.email,
    hashPassword(password),
    'employee',
    employee.id,
    'Legacy Staff',
  );
  await run(
    'INSERT INTO sessions VALUES(?,?,?)',
    tokenHash(token),
    id,
    new Date(Date.now() + 3600000).toISOString(),
  );
  await assert.rejects(login(employee.email, password), /incorrect/);
  assert.equal(await sessionUser(token), null);
  assert(!(await snapshot(it)).accounts.some((a: any) => a.id === id));
  for (const [action, data] of [
    ['account.password.set', { id, password: 'new' }],
    ['account.login.set', { id, login_name: 'legacy.login' }],
    ['employee.reset', { id: employee.id }],
  ] as const)
    await assert.rejects(mutate(it, action, data), /not found|do not have system logins/);
  await mutate(users[1], 'employee.save', { ...employee, position: 'Supervisor', active: true });
  assert.equal((await one('SELECT active FROM users WHERE id=?', id)).active, 0);
  assert.equal((await one('SELECT count(*) n FROM sessions WHERE user_id=?', id)).n, 0);
  assert.equal((await one('SELECT active FROM employees WHERE id=?', employee.id)).active, 1);
});

test('the department password form checks a supplied current password and still allows IT recovery', async () => {
  const target = users[3];
  const before = await one('SELECT password_hash FROM users WHERE id=?', target.id);
  const previous = await login(target.email, 'q');
  await assert.rejects(
    mutate(it, 'account.password.set', {
      id: target.id,
      current_password: 'incorrect',
      password: 'n',
    }),
    /Current password is incorrect/,
  );
  assert.equal(
    (await one('SELECT password_hash FROM users WHERE id=?', target.id)).password_hash,
    before.password_hash,
  );
  assert(await sessionUser(previous.token));
  await mutate(it, 'account.password.set', { id: target.id, current_password: 'q', password: 'n' });
  assert.equal(await sessionUser(previous.token), null);
  assert((await login(target.email, 'n')).token);
  await mutate(it, 'account.password.set', { id: target.id, current_password: '', password: 'r' });
  assert((await login(target.email, 'r')).token);
});
