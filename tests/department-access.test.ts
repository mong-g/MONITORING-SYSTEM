import { test } from 'node:test';
import assert from 'node:assert/strict';
import { configureTestDatabase } from './database-fixture.ts';
await configureTestDatabase('department-access');
const { all, one, run, verifyPassword } = await import('../src/lib/db.ts');
const { provisionDepartmentAccounts } = await import('../src/lib/department-accounts.ts');
const { mutate, snapshot } = await import('../src/lib/service.ts');
const { login, changePassword } = await import('../src/lib/accounts.ts');
let credentials: any[] = [];

test('department provisioning creates three editors, IT security and six monitors with unique private temporary credentials', async () => {
  const result = await provisionDepartmentAccounts(async (items) => {
    credentials = items;
  });
  assert.equal(result.created.length, 10);
  assert.equal(new Set(credentials.map((a) => a.password)).size, 10);
  const users = await all('SELECT * FROM users');
  assert.equal(users.filter((a) => a.role === 'admin').length, 2);
  assert.equal(users.filter((a) => a.role === 'concierge').length, 1);
  assert.equal(users.filter((a) => a.role === 'monitor').length, 6);
  for (const u of users) {
    assert.equal(u.must_change, u.role === 'it' ? 1 : 0);
    assert(verifyPassword(credentials.find((a) => a.email === u.email).password, u.password_hash));
    assert.equal(u.employee_id, null);
  }
  assert.equal((await one('SELECT count(*) n FROM employees')).n, 0);
  assert.equal((await one('SELECT count(*) n FROM departments')).n, 10);
  assert(!JSON.stringify(await all('SELECT * FROM audit_logs')).includes(credentials[0].password));
  const hashes = users.map((u) => u.password_hash);
  const again = await provisionDepartmentAccounts(async (items) => {
    assert.equal(items.length, 0);
  });
  assert.equal(again.created.length, 0);
  assert.equal(again.existing.length, 10);
  assert.deepEqual(
    (await all('SELECT password_hash FROM users')).map((u) => u.password_hash),
    hashes,
  );
});

test('Marketing has Admin employee and schedule permissions while security controls remain IT-only', async () => {
  const marketing = await one("SELECT * FROM users WHERE email='marketing@onyx'");
  assert.equal(marketing.role, 'admin');
  const department = await one("SELECT id FROM departments WHERE name='MARKETING'");
  await mutate(marketing, 'employee.save', {
    code: '00887766',
    first_name: 'Marketing',
    last_name: 'Tester',
    email: 'marketing.tester@example.test',
    department_id: department.id,
    position: 'Staff',
    hired_on: '2026-01-01',
  });
  const employee = await one("SELECT id FROM employees WHERE code='00887766'");
  await mutate(marketing, 'schedule.save', {
    employee_id: employee.id,
    work_date: '2026-11-30',
    start_time: '08:00',
    end_time: '17:00',
    state: 'published',
  });
  const schedule = await one('SELECT id FROM schedules WHERE employee_id=?', employee.id);
  assert(
    (await snapshot(marketing, '2026-11-30')).schedules.some((s: any) => s.id === schedule.id),
  );
  await mutate(marketing, 'employee.delete', { id: employee.id });
  assert.equal((await one('SELECT active FROM employees WHERE id=?', employee.id)).active, 0);
  await mutate(marketing, 'employee.restore', { id: employee.id });
  for (const action of ['account.password.set', 'account.login.set', 'department.delete'])
    await assert.rejects(
      mutate(marketing, action, { id: department.id }),
      (error: any) => error.status === 403,
    );
});

test('Concierge can create employees and create, edit, publish and remove schedules', async () => {
  const editor = await one("SELECT * FROM users WHERE role='concierge'");
  const secret = credentials.find((a) => a.email === editor.email).password;
  assert.equal(editor.must_change, 0);
  await assert.rejects(
    changePassword(editor.id, secret, 'x'),
    (error: any) => error.status === 403,
  );
  const department = await one("SELECT id FROM departments WHERE name='IT'");
  await mutate(editor, 'employee.save', {
    code: '10000001',
    first_name: 'Test',
    last_name: 'Person',
    email: 'test.person@example.test',
    department_id: department.id,
    position: 'Technician',
    hired_on: '2026-01-01',
  });
  const employee = await one("SELECT id FROM employees WHERE code='10000001'");
  await mutate(editor, 'schedule.save', {
    employee_id: employee.id,
    work_date: '2026-11-27',
    start_time: '08:00',
    end_time: '17:00',
    state: 'draft',
    remarks: 'Private internal note',
  });
  let schedule = await one('SELECT * FROM schedules WHERE employee_id=?', employee.id);
  await mutate(editor, 'schedule.save', {
    id: schedule.id,
    employee_id: employee.id,
    work_date: '2026-11-27',
    start_time: '09:00',
    end_time: '18:00',
    state: 'draft',
    remarks: 'Private internal note',
  });
  schedule = await one('SELECT * FROM schedules WHERE id=?', schedule.id);
  assert(schedule.starts_at.includes('01:00:00'));
  assert((await snapshot(editor, '2026-11-27')).schedules.some((s: any) => s.id === schedule.id));
  const monitor = {
    ...(await one("SELECT * FROM users WHERE role='monitor' LIMIT 1")),
    must_change: 0,
  };
  assert(!(await snapshot(monitor, '2026-11-27')).schedules.some((s: any) => s.id === schedule.id));
  await mutate(editor, 'schedule.state', { id: schedule.id, state: 'published' });
  const view = await snapshot(monitor, '2026-11-27');
  assert(view.schedules.some((s: any) => s.id === schedule.id));
  assert(!JSON.stringify(view).includes('Private internal note'));
  assert(!view.audit && !view.employees && !view.leaves && !view.retention_settings);
  await mutate(editor, 'roster.settings.save', {
    department_id: department.id,
    title: 'IT Working Schedule',
    copy_label: 'OFFICIAL COPY',
    notes: 'Posted schedule',
  });
  await mutate(editor, 'schedule.delete', { id: schedule.id });
  assert.equal(
    (await one('SELECT state FROM schedules WHERE id=?', schedule.id)).state,
    'cancelled',
  );
});

test('six monitoring accounts cannot change passwords or mutate operational data', async () => {
  for (const monitor of await all("SELECT * FROM users WHERE role='monitor'")) {
    const original = credentials.find((a) => a.email === monitor.email).password;
    assert((await login(monitor.email, original)).token);
    await assert.rejects(
      changePassword(monitor.id, original, 'x'),
      (error: any) => error.status === 403,
    );
    monitor.must_change = 0;
    for (const action of [
      'employee.save',
      'employee.reset',
      'department.save',
      'roster.settings.save',
      'schedule.save',
      'schedule.delete',
      'schedule.state',
      'attendance.in',
      'attendance.out',
      'attendance.adjust',
      'leave.submit',
      'leave.assign',
      'leave.review',
      'settings.save',
      'profile.save',
    ])
      await assert.rejects(mutate(monitor, action, {}), (e: any) => e.status === 403);
  }
});

test('provisioning preserves renamed portal logins without creating duplicate department accounts', async () => {
  const account = await one("SELECT id,password_hash FROM users WHERE email='bar@onyx'");
  await run('UPDATE users SET email=? WHERE id=?', 'bar.renamed', account.id);
  const result = await provisionDepartmentAccounts(async (items) => {
    assert.equal(items.length, 0);
  });
  assert.equal(result.created.length, 0);
  assert.equal(
    (await one('SELECT password_hash FROM users WHERE id=?', account.id)).password_hash,
    account.password_hash,
  );
  assert.equal(await one("SELECT id FROM users WHERE email='bar@onyx'"), undefined);
});

test('failed private credential delivery rolls back new accounts and preserves existing ones', async () => {
  const treasury = await one("SELECT * FROM users WHERE email='treasury@onyx'");
  await run(
    "UPDATE users SET email='original-treasury@onyx',name='Previous Treasury' WHERE id=?",
    treasury.id,
  );
  await assert.rejects(
    provisionDepartmentAccounts(async () => {
      throw Error('Delivery failed');
    }),
    /Delivery failed/,
  );
  assert.equal(await one("SELECT id FROM users WHERE email='treasury@onyx'"), undefined);
  assert.equal((await one('SELECT id FROM users WHERE id=?', treasury.id)).id, treasury.id);
});

test('staged provisioning keeps monitoring logins disabled until the new deployment is verified', async () => {
  for (const account of await all('SELECT id,email FROM users'))
    await run(
      'UPDATE users SET email=?,name=? WHERE id=?',
      'previous-' + account.email,
      'Previous ' + account.email,
      account.id,
    );
  let staged: any[] = [];
  await provisionDepartmentAccounts(
    async (items) => {
      staged = items;
    },
    { pendingMonitors: true },
  );
  for (const account of staged) {
    const stored = await one('SELECT active,must_change FROM users WHERE email=?', account.email);
    assert.equal(stored.must_change, account.role === 'it' ? 1 : 0);
    assert.equal(stored.active, account.role === 'monitor' ? 0 : 1);
    if (account.role === 'monitor')
      await assert.rejects(login(account.email, account.password), /incorrect/);
  }
  assert.equal(staged.length, 10);
});
