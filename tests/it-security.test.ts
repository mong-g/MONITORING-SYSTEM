import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { configureTestDatabase } from './database-fixture.ts';
await configureTestDatabase('it-security');
const { all, one, run, hashPassword, verifyPassword } = await import('../src/lib/db.ts');
const { login, changePassword, sessionUser } = await import('../src/lib/accounts.ts');
const { mutate, snapshot } = await import('../src/lib/service.ts');
const users: any[] = [];
for (const role of ['it', 'admin', 'concierge', 'monitor', 'employee']) {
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
  assert.equal(audit.length, 4);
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
  assert.equal(view.accounts.length, 5);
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
