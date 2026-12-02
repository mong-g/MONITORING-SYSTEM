import { configureTestDatabase } from './database-fixture.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
await configureTestDatabase('service');
const { run, one, all, transaction, hashPassword, verifyPassword, tokenHash } =
  await import('../src/lib/db.ts');
const { mutate, snapshot } = await import('../src/lib/service.ts');
const { shiftBounds, isPresentOnWorkDate } = await import('../src/lib/domain.ts');
const now = new Date('2026-11-24T04:00:00Z'),
  dep = randomUUID(),
  admin = { id: randomUUID(), role: 'admin', name: 'Test Admin', employee_id: null },
  monitor = { id: randomUUID(), role: 'monitor', name: 'Department Monitor' };
await run('INSERT INTO departments VALUES(?,?,1)', dep, 'Testing');
await run(
  'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
  admin.id,
  'admin@test.example',
  hashPassword('A long test password'),
  'admin',
  null,
  'Test Admin',
);
await run(
  'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
  monitor.id,
  'monitor@test.example',
  hashPassword('Another test password'),
  'monitor',
  null,
  'Department Monitor',
);
const leaveType = randomUUID();
await run('INSERT INTO leave_types VALUES(?,?,1)', leaveType, 'Personal Leave');
let employeeCode = 10000000;
async function employee(codeOverride?: string) {
  const id = randomUUID(),
    code = codeOverride || String(++employeeCode),
    email = code + '@test.example';
  await mutate(
    admin,
    'employee.save',
    {
      code,
      first_name: 'Test',
      last_name: 'Employee',
      email,
      department_id: dep,
      position: 'Tester',
      hired_on: '2026-01-01',
    },
    now,
  );
  // Legacy user rows remain only to exercise preserved historical references.
  const record = await one('SELECT id FROM employees WHERE email=?', email);
  await run(
    'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
    id,
    email,
    hashPassword('Legacy test password'),
    'employee',
    record.id,
    'Test Employee',
  );
  const user = await one('SELECT * FROM users WHERE id=?', id);
  return { ...user, must_change: 0 };
}
async function schedule(e: any, extra: any = {}) {
  await mutate(
    admin,
    'schedule.save',
    {
      employee_id: e.employee_id,
      work_date: '2026-11-24',
      start_time: '08:00',
      end_time: '17:00',
      ...extra,
    },
    now,
  );
  return await one(
    'SELECT * FROM schedules WHERE employee_id=? ORDER BY updated_at DESC',
    e.employee_id,
  );
}
test('Admin deletion revokes access, preserves history, and supports audited restoration', async () => {
  const e = await employee();
  const s = await schedule(e);
  await mutate(
    admin,
    'attendance.adjust',
    {
      schedule_id: s.id,
      confirmation: 'absent',
      reason: 'Test absence history',
    },
    now,
  );
  await mutate(
    admin,
    'leave.assign',
    {
      employee_id: e.employee_id,
      type_id: leaveType,
      starts_on: '2026-11-25',
      ends_on: '2026-11-25',
      reason: 'Test leave history',
    },
    now,
  );
  const { login, sessionUser } = await import('../src/lib/accounts.ts');
  const password = 'Deletion fixture password';
  await run('UPDATE users SET password_hash=? WHERE id=?', hashPassword(password), e.id);
  const token = 'a'.repeat(43);
  await run(
    'INSERT INTO sessions VALUES(?,?,?)',
    tokenHash(token),
    e.id,
    new Date(now.getTime() + 3600000).toISOString(),
  );
  assert.equal(await sessionUser(token, now), null);
  const history = {
    schedule: await one('SELECT * FROM schedules WHERE id=?', s.id),
    attendance: await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id),
    leave: await all('SELECT * FROM leave_requests WHERE employee_id=?', e.employee_id),
  };
  await mutate(admin, 'employee.delete', { id: e.employee_id }, now);
  assert.equal((await one('SELECT active FROM employees WHERE id=?', e.employee_id)).active, 0);
  assert.equal((await one('SELECT active FROM users WHERE id=?', e.id)).active, 0);
  assert.equal(await sessionUser(token, now), null);
  assert.equal((await one('SELECT count(*) n FROM sessions WHERE user_id=?', e.id)).n, 0);
  await assert.rejects(() => login(e.email, password, now.getTime()), /incorrect/);
  const data = await snapshot(admin, '2026-11-24', now);
  assert(data.employees.find((r: any) => r.id === e.employee_id).deleted_at);
  assert(!data.rows.some((r: any) => r.id === e.employee_id));
  assert(data.schedules.some((r: any) => r.id === s.id));
  await assert.rejects(() => schedule(e, { work_date: '2026-11-26' }), /active employee/);
  await mutate(admin, 'employee.delete', { id: e.employee_id }, now);
  assert.equal(
    (
      await one(
        "SELECT count(*) n FROM audit_logs WHERE target_id=? AND action='employee.deleted'",
        e.employee_id,
      )
    ).n,
    1,
  );
  await mutate(admin, 'employee.restore', { id: e.employee_id }, now);
  assert.equal(
    await one('SELECT * FROM employee_deletions WHERE employee_id=?', e.employee_id),
    undefined,
  );
  assert.equal((await one('SELECT active FROM employees WHERE id=?', e.employee_id)).active, 1);
  assert.equal((await one('SELECT active FROM users WHERE id=?', e.id)).active, 0);
  assert.equal(await sessionUser(token, now), null);
  await assert.rejects(() => login(e.email, password, now.getTime()), /incorrect/);
  assert.deepEqual(await one('SELECT * FROM schedules WHERE id=?', s.id), history.schedule);
  assert.deepEqual(
    await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id),
    history.attendance,
  );
  assert.deepEqual(
    await all('SELECT * FROM leave_requests WHERE employee_id=?', e.employee_id),
    history.leave,
  );
  assert(
    await one(
      "SELECT id FROM audit_logs WHERE target_id=? AND action='employee.restored'",
      e.employee_id,
    ),
  );
});

test('employee delete and restore are Admin-only and cannot target privileged accounts', async () => {
  const e = await employee();
  for (const role of ['concierge', 'it', 'monitor', 'employee']) {
    for (const action of ['employee.delete', 'employee.restore'])
      await assert.rejects(
        () => mutate({ ...e, role }, action, { id: e.employee_id }, now),
        (error: any) => error.status === 403,
      );
  }
  assert.equal((await one('SELECT active FROM employees WHERE id=?', e.employee_id)).active, 1);
  await run("UPDATE users SET role='admin' WHERE id=?", e.id);
  await assert.rejects(
    () => mutate(admin, 'employee.delete', { id: e.employee_id }, now),
    /Privileged accounts/,
  );
  assert.equal(
    await one('SELECT * FROM employee_deletions WHERE employee_id=?', e.employee_id),
    undefined,
  );
  await run("UPDATE users SET role='employee' WHERE id=?", e.id);
});

test('deleted legacy IDs can be corrected, but normal edits cannot bypass restoration', async () => {
  const e = await employee();
  await run("UPDATE employees SET code='123456789' WHERE id=?", e.employee_id);
  await mutate(admin, 'employee.delete', { id: e.employee_id }, now);
  await assert.rejects(
    () => mutate(admin, 'employee.restore', { id: e.employee_id }, now),
    /exactly 8 digits/,
  );
  const record = await one('SELECT * FROM employees WHERE id=?', e.employee_id);
  const edited = { ...record, code: '00998877', active: false };
  await assert.rejects(
    () => mutate({ ...admin, role: 'concierge' }, 'employee.save', edited, now),
    /Only Admin/,
  );
  await assert.rejects(
    () => mutate(admin, 'employee.save', { ...edited, active: true }, now),
    /Use Restore/,
  );
  await mutate(admin, 'employee.save', edited, now);
  await mutate(admin, 'employee.restore', { id: e.employee_id }, now);
  assert.equal(
    (await one('SELECT code FROM employees WHERE id=?', e.employee_id)).code,
    '00998877',
  );
});

test('restoration requires an active department and rolls back on failure', async () => {
  const e = await employee();
  const department = randomUUID();
  await run('INSERT INTO departments VALUES(?,?,0)', department, 'Archived Department');
  await mutate(admin, 'employee.delete', { id: e.employee_id }, now);
  await run('UPDATE employees SET department_id=? WHERE id=?', department, e.employee_id);
  await assert.rejects(
    () => mutate(admin, 'employee.restore', { id: e.employee_id }, now),
    /Restore the department/,
  );
  assert(await one('SELECT * FROM employee_deletions WHERE employee_id=?', e.employee_id));
  assert.equal((await one('SELECT active FROM employees WHERE id=?', e.employee_id)).active, 0);
  assert.equal((await one('SELECT active FROM users WHERE id=?', e.id)).active, 0);
});
test('password hashes use unique salts and verify securely', () => {
  const h = hashPassword('test-password');
  assert(verifyPassword('test-password', h));
  assert(!verifyPassword('incorrect', h));
  assert.notEqual(h, hashPassword('test-password'));
});
test('employee records can be created, edited, deleted and restored without any login account', async () => {
  const count = (await one('SELECT count(*) n FROM users')).n;
  const result = await mutate(
    admin,
    'employee.save',
    {
      code: '00004444',
      first_name: 'Staff',
      last_name: 'Member',
      email: 'staff-only@test.example',
      department_id: dep,
      position: 'Staff',
      hired_on: '2026-01-01',
    },
    now,
  );
  assert.equal(result.temporary_password, undefined);
  const e = await one("SELECT * FROM employees WHERE code='00004444'");
  await mutate(admin, 'employee.save', { ...e, position: 'Supervisor' }, now);
  const s = await schedule({ employee_id: e.id });
  await mutate(admin, 'employee.delete', { id: e.id }, now);
  await mutate(admin, 'employee.restore', { id: e.id }, now);
  assert.equal((await one('SELECT active FROM employees WHERE id=?', e.id)).active, 1);
  assert.equal((await one('SELECT count(*) n FROM users')).n, count);
  assert.equal(await one('SELECT id FROM users WHERE employee_id=?', e.id), undefined);
  assert((await snapshot(admin, '2026-11-24', now)).schedules.some((r: any) => r.id === s.id));
});

test('employee IDs preserve eight digits including leading zeroes and reject duplicate or invalid new IDs', async () => {
  const e = await employee('00123456');
  const stored = await one('SELECT * FROM employees WHERE id=?', e.employee_id);
  assert.equal(stored.code, '00123456');
  await assert.rejects(
    () =>
      mutate(
        admin,
        'employee.save',
        {
          ...stored,
          id: undefined,
          code: '1234567',
          email: 'invalid-id@test.example',
        },
        now,
      ),
    /exactly 8 digits/,
  );
  await assert.rejects(
    () =>
      mutate(
        admin,
        'employee.save',
        {
          ...stored,
          id: undefined,
          email: 'duplicate-id@test.example',
        },
        now,
      ),
    /unique|duplicate/i,
  );
  assert.equal(
    await one('SELECT id FROM users WHERE email=?', 'invalid-id@test.example'),
    undefined,
  );
  assert.equal(
    await one('SELECT id FROM users WHERE email=?', 'duplicate-id@test.example'),
    undefined,
  );
});
test('invalid employee field types cannot be saved and leave the employee and account unchanged', async () => {
  const e = await employee();
  const before = await one('SELECT * FROM employees WHERE id=?', e.employee_id);
  for (const invalid of [
    { first_name: 'Test123' },
    { last_name: 'Employee9' },
    { contact: '0912abc6789' },
    { contact: '912345678' },
    { contact: '91234567890' },
    { contact: '08123456789' },
    { contact: '+649123456789' },
    { position: 'Technician123' },
    { code: 'IT@001' },
    { code: '1234567' },
    { code: '123456789' },
    { code: '1234567A' },
    { code: ' 12345678' },
  ]) {
    await assert.rejects(
      async () => await mutate(admin, 'employee.save', { ...before, ...invalid }, now),
    );
    assert.deepEqual(await one('SELECT * FROM employees WHERE id=?', e.employee_id), before);
  }
  await mutate(
    admin,
    'employee.save',
    { ...before, first_name: 'José', contact: '09123456789' },
    now,
  );
  assert.equal(
    (await one('SELECT contact FROM employees WHERE id=?', e.employee_id)).contact,
    '+639123456789',
  );
  assert.equal((await one('SELECT name FROM users WHERE id=?', e.id)).name, 'José Employee');
});
test('numeric traps reject malformed minute values without writing changes', async () => {
  const e = await employee();
  for (const value of ['', ' ', '1e1', '1.5', '-1', true, null, {}, []]) {
    await assert.rejects(
      async () => await schedule(e, { break_minutes: value }),
      /whole numbers|Enter Break/,
    );
    await assert.rejects(
      async () => await mutate(admin, 'settings.save', { grace_minutes: value }, now),
      /whole numbers|Enter Grace/,
    );
  }
  assert.equal(
    (await one('SELECT count(*) n FROM schedules WHERE employee_id=?', e.employee_id)).n,
    0,
  );
  await assert.rejects(
    async () => await mutate(admin, 'settings.save', { grace_minutes: '61' }, now),
    /between 0 and 60/,
  );
  await schedule(e, { break_minutes: '30' });
  assert.equal(
    (await one('SELECT break_minutes FROM schedules WHERE employee_id=?', e.employee_id))
      .break_minutes,
    30,
  );
});
test('department and employee profile validation also applies on the server', async () => {
  const count = (await one('SELECT count(*) n FROM departments')).n;
  await assert.rejects(
    async () => await mutate(admin, 'department.save', { name: 'BAR123' }, now),
    /without numbers/,
  );
  assert.equal((await one('SELECT count(*) n FROM departments')).n, count);
  const e = await employee();
  await assert.rejects(
    async () => await mutate(e, 'profile.save', { contact: 'phone123' }, now),
    /digits only/,
  );
  assert.equal((await one('SELECT contact FROM employees WHERE id=?', e.employee_id)).contact, '');
  await assert.rejects(
    async () => await schedule(e, { start_time: 'bad' }),
    /valid work date and shift times/,
  );
  await assert.rejects(
    async () => await mutate(admin, 'settings.save', [] as any, now),
    /Invalid form submission/,
  );
});
test('employee management cannot assign privileged roles on create or edit', async () => {
  const e = await employee();
  const record = await one('SELECT * FROM employees WHERE id=?', e.employee_id);
  const count = (await one('SELECT count(*) n FROM employees')).n;
  for (const role of ['admin', 'concierge']) {
    await assert.rejects(
      async () =>
        await mutate(
          admin,
          'employee.save',
          {
            ...record,
            id: undefined,
            code: randomUUID(),
            email: randomUUID() + '@test.example',
            role,
          },
          now,
        ),
      /cannot assign administrator or concierge/,
    );
    await assert.rejects(
      async () => await mutate(admin, 'employee.save', { ...record, role }, now),
      /cannot assign administrator or concierge/,
    );
  }
  assert.equal((await one('SELECT count(*) n FROM employees')).n, count);
  assert.equal((await one('SELECT role FROM users WHERE id=?', e.id)).role, 'employee');
  await mutate(admin, 'employee.save', { ...record, first_name: 'Updated' }, now);
  assert.equal(
    (await one('SELECT first_name FROM employees WHERE id=?', e.employee_id)).first_name,
    'Updated',
  );
  assert.equal((await one('SELECT role FROM users WHERE id=?', e.id)).role, 'employee');
});
test('all mutation categories reject monitoring accounts', async () => {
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
    'settings.save',
    'profile.save',
  ])
    await assert.rejects(async () => await mutate(monitor, action, {}, now), /permission/);
});
test('department roster headings persist separately with admin-only access', async () => {
  await mutate(
    admin,
    'roster.settings.save',
    {
      department_id: dep,
      title: 'Custom department working schedule',
      copy_label: 'OPERATIONS COPY',
      notes: 'Important staffing note.',
    },
    now,
  );
  const saved = (await snapshot(admin, '2026-11-24', now)).roster_settings.find(
    (r: any) => r.department_id === dep,
  );
  assert.equal(saved.title, 'Custom department working schedule');
  assert.equal(saved.notes, 'Important staffing note.');
  const e = await employee();
  await assert.rejects(
    async () =>
      await mutate(e, 'roster.settings.save', { department_id: dep, title: 'Forbidden' }, now),
    /permission/,
  );
  assert.equal((await snapshot(e, '2026-11-24', now)).roster_settings, undefined);
  assert.equal(
    (await snapshot(monitor, '2026-11-24', now)).roster_settings.find(
      (r: any) => r.department_id === dep,
    ).title,
    'Custom department working schedule',
  );
  await assert.rejects(
    async () =>
      await mutate(
        admin,
        'roster.settings.save',
        { department_id: dep, title: 'x'.repeat(161) },
        now,
      ),
    /heading/,
  );
});
test('night duty may finish on an OFF work date but new shifts cannot start that date', async () => {
  const e = await employee();
  const night = await schedule(e, {
    work_date: '2026-11-23',
    start_time: '22:00',
    end_time: '07:00',
  });
  await schedule(e, { work_date: '2026-11-24', type: 'day_off' });
  await mutate(e, 'attendance.in', { schedule_id: night.id }, new Date('2026-11-23T14:00:00Z'));
  const current = (
    await snapshot(monitor, '2026-11-24', new Date('2026-11-23T17:00:00Z'))
  ).rows.find((r: any) => r.id === e.employee_id);
  assert.equal(current.availability, 'Currently On Duty');
  await assert.rejects(
    async () => await schedule(e, { start_time: '14:00', end_time: '23:00' }),
    /overlaps/,
  );
  await assert.rejects(
    async () =>
      await run(
        'INSERT INTO schedules SELECT ?,employee_id,work_date,name,starts_at,ends_at,break_minutes,type,state,remarks,created_by,updated_at FROM schedules WHERE employee_id=? AND type=?',
        randomUUID(),
        e.employee_id,
        'day_off',
      ),
    /overlaps/,
  );
  const next = (await snapshot(monitor, '2026-11-24', now)).rows.find(
    (r: any) => r.id === e.employee_id,
  );
  // A night shift without Time Out stays unconfirmed after its end, never on duty.
  assert.notEqual(next.availability, 'Currently On Duty');
});
test('editing a roster cell changes the existing assignment without self-overlap', async () => {
  const e = await employee(),
    s = await schedule(e);
  await mutate(
    admin,
    'schedule.save',
    {
      id: s.id,
      employee_id: e.employee_id,
      work_date: '2026-11-24',
      start_time: '14:00',
      end_time: '23:00',
      type: 'work',
      name: 'Afternoon Shift',
    },
    now,
  );
  let updated = await one('SELECT * FROM schedules WHERE id=?', s.id);
  assert.equal(updated.starts_at, shiftBounds('2026-11-24', '14:00', '23:00').starts_at);
  await mutate(
    admin,
    'schedule.save',
    {
      id: s.id,
      employee_id: e.employee_id,
      work_date: '2026-11-24',
      type: 'day_off',
      name: 'Day Off',
    },
    now,
  );
  updated = await one('SELECT * FROM schedules WHERE id=?', s.id);
  assert.equal(updated.type, 'day_off');
  assert.equal(
    (await one('SELECT count(*) n FROM schedules WHERE employee_id=?', e.employee_id)).n,
    1,
  );
});
test('schedule removal preserves history and allows a replacement assignment', async () => {
  const e = await employee(),
    s = await schedule(e);
  await assert.rejects(
    async () => await mutate(e, 'schedule.delete', { id: s.id }, now),
    /permission/,
  );
  await mutate(admin, 'schedule.delete', { id: s.id }, now);
  assert.equal((await one('SELECT state FROM schedules WHERE id=?', s.id)).state, 'cancelled');
  assert(
    await one("SELECT id FROM audit_logs WHERE target_id=? AND action='schedule.removed'", s.id),
  );
  await schedule(e, { start_time: '08:00', end_time: '17:00' });
  const replacement = await one(
    "SELECT * FROM schedules WHERE employee_id=? AND state<>'cancelled'",
    e.employee_id,
  );
  assert.equal(
    (
      await one(
        "SELECT count(*) n FROM schedules WHERE employee_id=? AND state<>'cancelled'",
        e.employee_id,
      )
    ).n,
    1,
  );
  assert.notEqual(replacement.id, s.id);
});
test('recorded attendance blocks schedule removal', async () => {
  const e = await employee(),
    s = await schedule(e);
  await mutate(e, 'attendance.in', { schedule_id: s.id }, now);
  await assert.rejects(
    async () => await mutate(admin, 'schedule.delete', { id: s.id }, now),
    /recorded attendance/,
  );
  assert.equal((await one('SELECT state FROM schedules WHERE id=?', s.id)).state, 'published');
});
test('administrator leave assignment requires confirmed replacement and updates availability', async () => {
  const e = await employee(),
    s = await schedule(e);
  const assignment = {
    employee_id: e.employee_id,
    type_id: leaveType,
    starts_on: '2026-11-24',
    ends_on: '2026-11-24',
    reason: 'Private administrator leave reason.',
  };
  await assert.rejects(async () => await mutate(e, 'leave.assign', assignment, now), /permission/);
  await assert.rejects(
    async () => await mutate(admin, 'leave.assign', assignment, now),
    /Confirm replacing/,
  );
  assert.equal((await one('SELECT state FROM schedules WHERE id=?', s.id)).state, 'published');
  assert.equal(
    (await one('SELECT count(*) n FROM leave_requests WHERE employee_id=?', e.employee_id)).n,
    0,
  );
  await mutate(admin, 'leave.assign', { ...assignment, replace_conflicting_schedules: true }, now);
  const leave = await one('SELECT * FROM leave_requests WHERE employee_id=?', e.employee_id);
  assert.equal(leave.status, 'approved');
  assert.equal(leave.reviewed_by, admin.id);
  assert.equal((await one('SELECT state FROM schedules WHERE id=?', s.id)).state, 'cancelled');
  const view = await snapshot(monitor, '2026-11-24', now);
  assert.equal(view.rows.find((r: any) => r.id === e.employee_id).status, 'On Leave');
  assert(!JSON.stringify(view).includes(assignment.reason));
  await mutate(
    admin,
    'leave.assign',
    { ...assignment, id: leave.id, starts_on: '2026-11-25', ends_on: '2026-11-26' },
    now,
  );
  assert.equal(
    (await one('SELECT count(*) n FROM leave_requests WHERE employee_id=?', e.employee_id)).n,
    1,
  );
  assert.equal(
    (await one('SELECT starts_on FROM leave_requests WHERE id=?', leave.id)).starts_on,
    '2026-11-25',
  );
  await mutate(admin, 'leave.review', { id: leave.id, status: 'cancelled' }, now);
  assert.equal(
    (await one('SELECT status FROM leave_requests WHERE id=?', leave.id)).status,
    'cancelled',
  );
  assert.equal((await one('SELECT state FROM schedules WHERE id=?', s.id)).state, 'cancelled');
});
test('approved leave cannot replace recorded attendance or pending leave requests', async () => {
  const e = await employee(),
    s = await schedule(e),
    values = {
      employee_id: e.employee_id,
      type_id: leaveType,
      starts_on: '2026-11-24',
      ends_on: '2026-11-24',
      reason: 'Approved leave.',
      replace_conflicting_schedules: true,
    };
  await mutate(e, 'attendance.in', { schedule_id: s.id }, now);
  await assert.rejects(
    async () => await mutate(admin, 'leave.assign', values, now),
    /recorded attendance/,
  );
  assert.equal(
    (await one('SELECT count(*) n FROM leave_requests WHERE employee_id=?', e.employee_id)).n,
    0,
  );
  assert.equal((await one('SELECT state FROM schedules WHERE id=?', s.id)).state, 'published');
  const other = await employee();
  await mutate(
    other,
    'leave.submit',
    {
      type_id: leaveType,
      starts_on: '2026-11-24',
      ends_on: '2026-11-24',
      reason: 'Pending request.',
    },
    now,
  );
  await assert.rejects(
    async () =>
      await mutate(admin, 'leave.assign', { ...values, employee_id: other.employee_id }, now),
    /pending or approved/,
  );
  assert.equal(
    (await one('SELECT status FROM leave_requests WHERE employee_id=?', other.employee_id)).status,
    'pending',
  );
});
test('confirmed leave replacement includes an overlapping previous night shift', async () => {
  const e = await employee(),
    s = await schedule(e, { work_date: '2026-11-23', start_time: '22:00', end_time: '07:00' });
  await mutate(
    admin,
    'leave.assign',
    {
      employee_id: e.employee_id,
      type_id: leaveType,
      starts_on: '2026-11-24',
      ends_on: '2026-11-24',
      reason: 'Approved day leave.',
      replace_conflicting_schedules: true,
    },
    now,
  );
  assert.equal((await one('SELECT state FROM schedules WHERE id=?', s.id)).state, 'cancelled');
});
test('employees cannot administer schedules or other accounts', async () => {
  const e = await employee();
  await assert.rejects(async () => await mutate(e, 'schedule.save', {}, now), /permission/);
  await assert.rejects(async () => await mutate(e, 'employee.save', {}, now), /permission/);
});
test('duplicate employee IDs are rejected and no partial account is created', async () => {
  const e = await employee(),
    old = await one('SELECT * FROM employees WHERE id=?', e.employee_id),
    n = (await one('SELECT count(*) n FROM users')).n;
  await assert.rejects(
    async () =>
      await mutate(
        admin,
        'employee.save',
        { ...old, id: undefined, email: randomUUID() + '@test.example' },
        now,
      ),
    /unique/i,
  );
  assert.equal((await one('SELECT count(*) n FROM users')).n, n);
});
test('schedule overlap prevented by service and database', async () => {
  const e = await employee(),
    s = await schedule(e);
  await assert.rejects(
    async () => await schedule(e, { start_time: '16:00', end_time: '23:00' }),
    /overlaps/,
  );
  await assert.rejects(
    async () =>
      await run(
        'INSERT INTO schedules SELECT ?,employee_id,work_date,name,starts_at,ends_at,break_minutes,type,state,remarks,created_by,updated_at FROM schedules WHERE id=?',
        randomUUID(),
        s.id,
      ),
    /overlaps/,
  );
});
test('drafts are hidden from employee and monitoring snapshots', async () => {
  const e = await employee();
  await schedule(e, { state: 'draft' });
  assert.equal((await snapshot(e, '2026-11-24', now)).schedules.length, 0);
  assert.equal(
    (await snapshot(monitor, '2026-11-24', now)).rows.find((r: any) => r.id === e.employee_id)
      .schedule,
    null,
  );
});
test('overnight duty appears on next day and clears after Time Out', async () => {
  const e = await employee(),
    s = await schedule(e, { work_date: '2026-11-23', start_time: '22:00', end_time: '06:00' }),
    night = new Date('2026-11-23T16:00:00Z');
  await mutate(e, 'attendance.in', { schedule_id: s.id }, night);
  let r = (await snapshot(monitor, '2026-11-24', night)).rows.find(
    (r: any) => r.id === e.employee_id,
  );
  assert.equal(r.availability, 'Currently On Duty');
  await mutate(e, 'attendance.out', { schedule_id: s.id }, new Date('2026-11-23T17:00:00Z'));
  r = (await snapshot(monitor, '2026-11-24', new Date('2026-11-23T18:00:00Z'))).rows.find(
    (r: any) => r.id === e.employee_id,
  );
  assert.equal(r.status, 'Present');
  assert.equal(r.availability, 'Off Duty');
});
test('duplicate Time In and Time Out are prevented; timestamps come from server', async () => {
  const e = await employee(),
    s = await schedule(e);
  await mutate(e, 'attendance.in', { schedule_id: s.id, time_in: '1900-01-01' }, now);
  assert.equal(
    (await one('SELECT time_in FROM attendance_records WHERE schedule_id=?', s.id)).time_in,
    now.toISOString(),
  );
  await assert.rejects(
    async () => await mutate(e, 'attendance.in', { schedule_id: s.id }, now),
    /already recorded/,
  );
  await mutate(e, 'attendance.out', { schedule_id: s.id }, now);
  await assert.rejects(
    async () => await mutate(e, 'attendance.out', { schedule_id: s.id }, now),
    /already recorded/,
  );
});
test('employee cannot time in for another employee', async () => {
  const a = await employee(),
    b = await employee(),
    s = await schedule(a);
  await assert.rejects(
    async () => await mutate(b, 'attendance.in', { schedule_id: s.id }, now),
    /not found/,
  );
});
test('pending leave does not change attendance; approved leave does', async () => {
  const e = await employee();
  await schedule(e);
  await mutate(
    e,
    'leave.submit',
    {
      type_id: leaveType,
      starts_on: '2026-11-24',
      ends_on: '2026-11-24',
      reason: 'Private medical information',
    },
    now,
  );
  let r = (await snapshot(monitor, '2026-11-24', now)).rows.find(
    (r: any) => r.id === e.employee_id,
  );
  assert.equal(r.status, 'Present');
  assert.equal(r.presence_source, 'schedule');
  const l = await one('SELECT id FROM leave_requests WHERE employee_id=?', e.employee_id);
  await mutate(admin, 'leave.review', { id: l.id, status: 'approved' }, now);
  r = (await snapshot(monitor, '2026-11-24', now)).rows.find((r: any) => r.id === e.employee_id);
  assert.equal(r.status, 'On Leave');
});
test('monitoring payload excludes confidential fields, account data and leave reasons', async () => {
  const d = await snapshot(monitor, '2026-11-24', now),
    json = JSON.stringify(d);
  assert(!d.leaves && !d.employees && !d.audit && !d.profile);
  for (const key of [
    'Private medical information',
    'password_hash',
    'contact',
    'email',
    'remarks',
    'created_by',
  ])
    assert(!json.includes('"' + key + '"') && !json.includes('Private medical information'));
});
test('employees only receive their own profile, schedules and leave', async () => {
  const e = await employee();
  await schedule(e);
  const d = await snapshot(e, '2026-11-24', now);
  assert.equal(d.rows.length, 1);
  assert.equal(d.rows[0].id, e.employee_id);
  assert(d.schedules.every((s: any) => s.employee_id === e.employee_id));
});
test('leave conflicts are rejected; approved leave schedule conflict requires acknowledgment', async () => {
  const e = await employee();
  await mutate(
    e,
    'leave.submit',
    {
      type_id: leaveType,
      starts_on: '2026-11-25',
      ends_on: '2026-11-26',
      reason: 'Personal leave',
    },
    now,
  );
  await assert.rejects(
    async () =>
      await mutate(
        e,
        'leave.submit',
        { type_id: leaveType, starts_on: '2026-11-26', ends_on: '2026-11-27', reason: 'Overlap' },
        now,
      ),
    /already have/,
  );
  const l = await one('SELECT id FROM leave_requests WHERE employee_id=?', e.employee_id);
  await mutate(admin, 'leave.review', { id: l.id, status: 'approved' }, now);
  await assert.rejects(
    async () => await schedule(e, { work_date: '2026-11-25' }),
    /conflicts with approved leave/,
  );
  await schedule(e, { work_date: '2026-11-25', acknowledge_leave: true });
});
test('absence requires a correction reason and time-in cannot become absence', async () => {
  const e = await employee(),
    s = await schedule(e);
  await assert.rejects(
    async () =>
      await mutate(
        admin,
        'attendance.adjust',
        { schedule_id: s.id, confirmation: 'absent', reason: '' },
        now,
      ),
    /reason/,
  );
  await mutate(e, 'attendance.in', { schedule_id: s.id }, now);
  await assert.rejects(
    async () =>
      await mutate(
        admin,
        'attendance.adjust',
        { schedule_id: s.id, confirmation: 'absent', reason: 'Wrong employee' },
        now,
      ),
    /cannot be marked absent/,
  );
});
test('attendance history blocks schedule editing and preserves scheduled timestamps', async () => {
  const e = await employee(),
    s = await schedule(e);
  await mutate(e, 'attendance.in', { schedule_id: s.id }, now);
  await assert.rejects(
    async () =>
      await mutate(
        admin,
        'schedule.save',
        { ...s, id: s.id, start_time: '09:00', end_time: '18:00' },
        now,
      ),
    /Preserve its history/,
  );
  assert.equal(
    (await one('SELECT scheduled_start FROM attendance_records WHERE schedule_id=?', s.id))
      .scheduled_start,
    s.starts_at,
  );
});
test('historical dates suppress current availability', async () => {
  const e = await employee();
  await schedule(e);
  assert.equal(
    (await snapshot(monitor, '2026-11-24', new Date('2026-11-25T04:00:00Z'))).rows.find(
      (r: any) => r.id === e.employee_id,
    ).availability,
    'Historical record',
  );
});
test('last year schedules remain retrievable after new schedules and employee deactivation', async () => {
  const e = await employee();
  const old = await schedule(e, {
    work_date: '2025-11-26',
    start_time: '06:00',
    end_time: '15:00',
  });
  await schedule(e, { work_date: '2026-11-26', start_time: '14:00', end_time: '23:00' });
  const record = await one('SELECT * FROM employees WHERE id=?', e.employee_id);
  await mutate(admin, 'employee.save', { ...record, active: false }, now);
  await assert.rejects(() => schedule(e, { work_date: '2026-11-27' }), /Select an active employee/);
  const historical = await snapshot(admin, '2025-11-26', now);
  const saved = historical.schedules.find((s: any) => s.id === old.id);
  assert(saved);
  assert.equal(saved.work_date, '2025-11-26');
  assert.equal(saved.starts_at, old.starts_at);
  assert(historical.employees.some((r: any) => r.id === e.employee_id && r.active === 0));
  assert.equal(
    (await one('SELECT count(*) n FROM schedules WHERE employee_id=?', e.employee_id)).n,
    2,
  );
});
test('audit history cannot be updated or deleted', async () => {
  const a = await one('SELECT id FROM audit_logs LIMIT 1');
  await assert.rejects(
    async () => await run("UPDATE audit_logs SET action='tampered' WHERE id=?", a.id),
    /immutable/,
  );
  await assert.rejects(
    async () => await run('DELETE FROM audit_logs WHERE id=?', a.id),
    /immutable/,
  );
});
test('transaction rollback preserves database consistency', async () => {
  const id = randomUUID();
  await assert.rejects(
    async () =>
      await transaction(async () => {
        await run('INSERT INTO departments VALUES(?,?,1)', id, 'Rollback test');
        throw Error('rollback');
      }),
  );
  assert.equal(await one('SELECT * FROM departments WHERE id=?', id), undefined);
});
test('department deactivation cannot bypass IT-only removal', async () => {
  await assert.rejects(
    async () =>
      await mutate(admin, 'department.save', { id: dep, name: 'Testing', active: false }, now),
    /permission/,
  );
});
test('explicit correction can clear mistaken timestamps while retaining original audit values', async () => {
  const e = await employee(),
    s = await schedule(e);
  await mutate(e, 'attendance.in', { schedule_id: s.id }, now);
  await mutate(
    admin,
    'attendance.adjust',
    {
      schedule_id: s.id,
      confirmation: 'absent',
      clear_times: true,
      reason: 'Mistaken clock-in verified by supervisor.',
    },
    now,
  );
  const a = await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id);
  assert.equal(a.time_in, null);
  assert.equal(a.confirmation, 'absent');
  const history = await one(
    "SELECT * FROM audit_logs WHERE target_id=? AND action='attendance.adjusted'",
    s.id,
  );
  assert.equal(JSON.parse(history.before_value).time_in, now.toISOString());
});
test('automatic presence does not write timestamps and Admin or Concierge can override it', async () => {
  const concierge = { id: randomUUID(), role: 'concierge', name: 'Test Concierge' };
  await run(
    'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
    concierge.id,
    randomUUID() + '@test.example',
    hashPassword('Test only'),
    'concierge',
    null,
    concierge.name,
  );
  for (const actor of [admin, concierge]) {
    const e = await employee(),
      s = await schedule(e);
    const row = async (at = now) =>
      (await snapshot(monitor, '2026-11-24', at)).rows.find((r: any) => r.id === e.employee_id);
    const initial = await row();
    assert.equal(initial.status, 'Present');
    assert.equal(initial.availability, 'Currently On Duty');
    assert.equal(initial.presence_source, 'schedule');
    assert.equal(initial.attendance, null);
    assert.equal(
      await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id),
      undefined,
    );
    for (const role of ['monitor', 'it', 'employee']) {
      await assert.rejects(
        () =>
          mutate(
            { ...e, role },
            'attendance.adjust',
            { schedule_id: s.id, confirmation: 'absent', reason: 'Unauthorized absence' },
            now,
          ),
        /permission/,
      );
    }
    await mutate(
      actor,
      'attendance.adjust',
      { schedule_id: s.id, confirmation: 'absent', reason: 'Employee did not report for duty.' },
      now,
    );
    assert.equal((await row()).status, 'Absent');
    assert.equal((await row()).availability, 'Unavailable');
    const saved = await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id);
    assert.equal(saved.time_in, null);
    assert.equal(saved.time_out, null);
    const roster = (await snapshot(monitor, '2026-11-24', now)).schedules.find(
      (r: any) => r.id === s.id,
    );
    assert.equal(roster.attendance_confirmation, 'absent');
    const audit = await one(
      "SELECT * FROM audit_logs WHERE target_id=? AND action='attendance.adjusted'",
      s.id,
    );
    assert.equal(audit.user_id, actor.id);
    assert.equal((await row(new Date('2026-11-26T04:00:00Z'))).status, 'Absent');
    await mutate(
      actor,
      'attendance.adjust',
      {
        schedule_id: s.id,
        confirmation: 'present',
        reason: 'Employee arrived; absence corrected.',
      },
      now,
    );
    assert.equal((await row()).status, 'Present');
    assert.equal((await row()).availability, 'Currently On Duty');
  }
});

test('current absence overrides presence from another shift in the same day', async () => {
  const e = await employee();
  await schedule(e, { start_time: '06:00', end_time: '10:00' });
  await schedule(e, { start_time: '11:00', end_time: '18:00' });
  const currentShift = await one(
    'SELECT id FROM schedules WHERE employee_id=? AND starts_at=?',
    e.employee_id,
    shiftBounds('2026-11-24', '11:00', '18:00').starts_at,
  );
  await mutate(
    admin,
    'attendance.adjust',
    {
      schedule_id: currentShift.id,
      confirmation: 'absent',
      reason: 'Employee missed the second shift.',
    },
    now,
  );
  const row = (await snapshot(monitor, '2026-11-24', now)).rows.find(
    (r: any) => r.id === e.employee_id,
  );
  assert.equal(row.status, 'Absent');
  assert.equal(row.availability, 'Unavailable');
  assert.equal(row.presence_source, null);
  assert(row.shifts.some((shift: any) => shift.status === 'Present'));
});

test('a completed morning shift does not mask an upcoming second shift', async () => {
  const e = await employee();
  const first = await schedule(e, { start_time: '06:00', end_time: '10:00' });
  await mutate(e, 'attendance.in', { schedule_id: first.id }, new Date('2026-11-23T22:00:00Z'));
  await mutate(e, 'attendance.out', { schedule_id: first.id }, new Date('2026-11-24T02:00:00Z'));
  await schedule(e, { start_time: '14:00', end_time: '22:00' });
  const r = (await snapshot(monitor, '2026-11-24', now)).rows.find(
    (r: any) => r.id === e.employee_id,
  );
  assert.equal(r.status, 'Upcoming Shift');
  assert.equal(r.availability, 'Not Yet On Duty');
  assert.equal(r.presence_source, null);
  assert(r.shifts.some((shift: any) => shift.status === 'Present'));
  assert.equal(r.schedule.starts_at, shiftBounds('2026-11-24', '14:00', '22:00').starts_at);
});

test('a mistaken absence can be removed, then the schedule edited or deleted with its audit history intact', async () => {
  const editors = [admin];
  for (const [role, name] of [
    ['concierge', 'Concierge'],
    ['admin', 'MARKETING'],
  ]) {
    const actor = { id: randomUUID(), role, name, employee_id: null };
    await run(
      'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
      actor.id,
      actor.id + '@absence.test',
      hashPassword('q'),
      role,
      null,
      name,
    );
    editors.push(actor);
  }
  for (const actor of editors) {
    const e = await employee(),
      s = await schedule(e);
    await mutate(
      actor,
      'attendance.adjust',
      {
        schedule_id: s.id,
        confirmation: 'absent',
        reason: 'Mistaken absence for regression testing.',
      },
      now,
    );
    const original = await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id);
    await mutate(
      actor,
      'attendance.adjust',
      { schedule_id: s.id, confirmation: 'automatic', reason: 'Absence was selected by mistake.' },
      now,
    );
    assert.equal(
      await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id),
      undefined,
    );
    const data = await snapshot(actor, '2026-11-24', now);
    const shift = data.schedules.find((s: any) => s.id === original.schedule_id);
    assert(!shift.attendance_locked);
    assert.equal(shift.attendance_confirmation, null);
    const row = data.rows.find((row: any) => row.id === e.employee_id);
    assert.equal(row.status, 'Present');
    assert.equal(row.presence_source, 'schedule');
    const cleared = await one(
      "SELECT * FROM audit_logs WHERE target_id=? AND action='attendance.absence_cleared'",
      s.id,
    );
    assert.equal(cleared.user_id, actor.id);
    assert.deepEqual(JSON.parse(cleared.before_value), original);
    assert.equal(cleared.after_value, null);
    await mutate(
      actor,
      'schedule.save',
      {
        id: s.id,
        employee_id: e.employee_id,
        work_date: '2026-11-24',
        start_time: '13:00',
        end_time: '22:00',
        name: 'Afternoon Shift',
      },
      now,
    );
    const edited = (await snapshot(monitor, '2026-11-24', now)).rows.find(
      (row: any) => row.id === e.employee_id,
    );
    assert.equal(edited.status, 'Upcoming Shift');
    assert.equal(edited.schedule.starts_at, shiftBounds('2026-11-24', '13:00', '22:00').starts_at);
    await mutate(actor, 'schedule.delete', { id: s.id }, now);
    assert.equal((await one('SELECT state FROM schedules WHERE id=?', s.id)).state, 'cancelled');
    assert(
      await one(
        "SELECT id FROM audit_logs WHERE target_id=? AND action='attendance.adjusted'",
        s.id,
      ),
    );
    assert(await one('SELECT id FROM audit_logs WHERE id=?', cleared.id));
  }
});

test('absence removal requires an authorized editor and a reason, and never clears recorded attendance', async () => {
  const e = await employee(),
    s = await schedule(e);
  const clear = {
    schedule_id: s.id,
    confirmation: 'automatic',
    reason: 'Correct a mistaken absence.',
  };
  await mutate(admin, 'attendance.adjust', { ...clear, confirmation: 'absent' }, now);
  const original = await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id);
  for (const role of ['it', 'monitor', 'employee'])
    await assert.rejects(
      mutate({ ...e, role }, 'attendance.adjust', clear, now),
      (error: any) => error.status === 403,
    );
  await assert.rejects(
    mutate(admin, 'attendance.adjust', { ...clear, reason: '' }, now),
    /correction reason/,
  );
  assert.deepEqual(
    await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id),
    original,
  );
  await mutate(
    admin,
    'attendance.adjust',
    { ...clear, confirmation: 'present', time_in: now.toISOString() },
    now,
  );
  const clocked = await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id);
  await assert.rejects(mutate(admin, 'attendance.adjust', clear, now), /Only an absence/);
  assert.deepEqual(
    await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id),
    clocked,
  );
  await assert.rejects(mutate(admin, 'schedule.delete', { id: s.id }, now), /recorded attendance/);
});

test('absence removal rolls back if the audit record cannot be written', async () => {
  const e = await employee(),
    s = await schedule(e);
  await mutate(
    admin,
    'attendance.adjust',
    { schedule_id: s.id, confirmation: 'absent', reason: 'Test absence.' },
    now,
  );
  const original = await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id);
  await assert.rejects(
    mutate(
      { ...admin, id: randomUUID() },
      'attendance.adjust',
      { schedule_id: s.id, confirmation: 'automatic', reason: 'Audit write must succeed.' },
      now,
    ),
  );
  assert.deepEqual(
    await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id),
    original,
  );
});

test('completed overnight presence never marks the next night shift as already present', async () => {
  const e = await employee();
  await schedule(e, { work_date: '2026-11-23', start_time: '21:00', end_time: '06:00' });
  await schedule(e, { work_date: '2026-11-24', start_time: '21:00', end_time: '06:00' });
  for (const actor of [admin, monitor]) {
    for (const [at, workDate, status, availability] of [
      ['2026-11-23T21:59:59Z', '2026-11-23', 'Present', 'Currently On Duty'],
      ['2026-11-23T22:00:00Z', '2026-11-24', 'Upcoming Shift', 'Not Yet On Duty'],
      ['2026-11-24T04:00:00Z', '2026-11-24', 'Upcoming Shift', 'Not Yet On Duty'],
      ['2026-11-24T12:59:59Z', '2026-11-24', 'Upcoming Shift', 'Not Yet On Duty'],
      ['2026-11-24T13:00:00Z', '2026-11-24', 'Present', 'Currently On Duty'],
    ]) {
      const row = (await snapshot(actor, '2026-11-24', new Date(at))).rows.find(
        (row: any) => row.id === e.employee_id,
      );
      assert.equal(row.schedule.work_date, workDate);
      assert.equal(row.status, status);
      assert.equal(row.availability, availability);
      assert.equal(row.presence_source, status === 'Present' ? 'schedule' : null);
      assert(
        row.shifts.some(
          (shift: any) => shift.work_date === '2026-11-23' && shift.status === 'Present',
        ),
      );
    }
  }
});

test('Present counts use the shift work date while overnight duty crosses midnight', async () => {
  const nightOnly = await employee();
  const consecutiveNights = await employee();
  const morning = await employee();
  for (const e of [nightOnly, consecutiveNights])
    await schedule(e, { work_date: '2026-11-23', start_time: '21:00', end_time: '06:00' });
  await schedule(consecutiveNights, { start_time: '21:00', end_time: '06:00' });
  await schedule(morning, { start_time: '06:00', end_time: '15:00' });
  const ids = [nightOnly.employee_id, consecutiveNights.employee_id, morning.employee_id];
  for (const actor of [admin, monitor]) {
    for (const [at, presentIds, onDutyCount] of [
      ['2026-11-23T21:59:59Z', [], 2], // 05:59:59: yesterday's night is still running.
      ['2026-11-23T22:00:00Z', [morning.employee_id], 1], // 06:00: morning starts.
      ['2026-11-24T07:00:00Z', [morning.employee_id], 0], // 15:00: present, off duty.
      ['2026-11-24T13:00:00Z', [consecutiveNights.employee_id, morning.employee_id], 1],
    ] as const) {
      const data = await snapshot(actor, '2026-11-24', new Date(at));
      const rows = data.rows.filter((r: any) => ids.includes(r.id));
      assert.deepEqual(
        rows
          .filter((r: any) => isPresentOnWorkDate(r, data.selected))
          .map((r: any) => r.id)
          .sort(),
        [...presentIds].sort(),
      );
      assert.equal(
        rows.filter((r: any) => r.availability === 'Currently On Duty').length,
        onDutyCount,
      );
      const oldNight = rows.find((r: any) => r.id === nightOnly.employee_id);
      assert(isPresentOnWorkDate(oldNight, '2026-11-23'));
      assert(!isPresentOnWorkDate(oldNight, '2026-11-24'));
    }
  }
});

test('November 30 night starts that evening and the next morning uses its own assignment', async () => {
  const e = await employee();
  await schedule(e, { work_date: '2026-11-30', start_time: '21:00', end_time: '06:00' });
  await schedule(e, { work_date: '2026-12-01', start_time: '08:00', end_time: '17:00' });
  const night = await one(
    'SELECT * FROM schedules WHERE employee_id=? AND work_date=?',
    e.employee_id,
    '2026-11-30',
  );
  assert.equal(night.starts_at, '2026-11-30T13:00:00.000Z');
  assert.equal(night.ends_at, '2026-11-30T22:00:00.000Z');
  for (const [at, selected, workDate, status, availability] of [
    ['2026-11-30T12:59:59Z', '2026-11-30', '2026-11-30', 'Upcoming Shift', 'Not Yet On Duty'],
    ['2026-11-30T13:00:00Z', '2026-11-30', '2026-11-30', 'Present', 'Currently On Duty'],
    ['2026-11-30T21:59:59Z', '2026-12-01', '2026-11-30', 'Present', 'Currently On Duty'],
    ['2026-11-30T22:00:00Z', '2026-12-01', '2026-12-01', 'Upcoming Shift', 'Not Yet On Duty'],
    ['2026-12-01T00:00:00Z', '2026-12-01', '2026-12-01', 'Present', 'Currently On Duty'],
  ]) {
    const row = (await snapshot(monitor, selected, new Date(at))).rows.find(
      (r: any) => r.id === e.employee_id,
    );
    assert.equal(row.schedule.work_date, workDate);
    assert.equal(row.status, status);
    assert.equal(row.availability, availability);
    assert.equal(row.attendance, null);
  }
  await mutate(
    admin,
    'attendance.adjust',
    {
      schedule_id: night.id,
      confirmation: 'absent',
      reason: 'Absence applies to this night assignment only.',
    },
    new Date('2026-11-30T13:00:00Z'),
  );
  const morning = (
    await snapshot(monitor, '2026-12-01', new Date('2026-12-01T00:00:00Z'))
  ).rows.find((r: any) => r.id === e.employee_id);
  assert.equal(morning.status, 'Present');
  assert.equal(morning.attendance, null);
  assert(morning.shifts.some((s: any) => s.work_date === '2026-11-30' && s.status === 'Absent'));
});
