import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { configureTestDatabase } from './database-fixture.ts';
await configureTestDatabase('retention');
const { one, run } = await import('../src/lib/db.ts');
const { mutate } = await import('../src/lib/service.ts');
const { retentionCutoff } = await import('../src/lib/retention.ts');
const now = new Date('2027-02-27T02:00:00Z'),
  department = randomUUID(),
  employee = randomUUID();
const admin = { id: randomUUID(), role: 'admin', employee_id: null, must_change: 0 };
await run('INSERT INTO departments VALUES(?,?,1)', department, 'Retention Testing');
await run(
  'INSERT INTO employees VALUES(?,?,?,?,?,?,?,?,?,?,?)',
  employee,
  'RET-001',
  'Test',
  'Employee',
  department,
  'Staff',
  'retention@test.example',
  '',
  '2025-01-01',
  1,
  now.toISOString(),
);
await run(
  'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
  admin.id,
  'retention-admin@test.example',
  'unused',
  'admin',
  null,
  'Retention Admin',
);
beforeEach(async () => {
  await run("UPDATE system_settings SET value='0' WHERE key='retention_enabled'");
  await run("UPDATE system_settings SET value='1000000000' WHERE key='storage_budget_bytes'");
  await run('DELETE FROM attendance_records');
  await run('DELETE FROM schedules');
});
async function record(day: string, attendance: 'closed' | 'open' | 'none' = 'closed') {
  const id = randomUUID(),
    start = day + 'T00:00:00.000Z',
    end = day + 'T09:00:00.000Z';
  await run(
    'INSERT INTO schedules VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    id,
    employee,
    day,
    'Office Shift',
    start,
    end,
    60,
    'work',
    'published',
    '',
    admin.id,
    start,
  );
  if (attendance !== 'none')
    await run(
      'INSERT INTO attendance_records VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
      randomUUID(),
      id,
      employee,
      start,
      attendance === 'closed' ? end : null,
      'present',
      'admin',
      admin.id,
      end,
      '',
      start,
      end,
    );
  return id;
}
async function pressure() {
  await run("UPDATE system_settings SET value='1' WHERE key='retention_enabled'");
  await run("UPDATE system_settings SET value='1' WHERE key='storage_budget_bytes'");
}
async function incoming(extra: Record<string, any> = {}) {
  return mutate(
    admin,
    'schedule.save',
    {
      employee_id: employee,
      work_date: '2027-03-01',
      start_time: '08:00',
      end_time: '17:00',
      ...extra,
    },
    now,
  );
}
test('three-month cutoff uses Philippine calendar dates and clamps month ends', () => {
  assert.equal(retentionCutoff(now), '2026-11-27');
  assert.equal(retentionCutoff(new Date('2027-05-31T02:00:00Z')), '2027-02-28');
  assert.equal(retentionCutoff(new Date('2028-05-31T02:00:00Z')), '2028-02-29');
  assert.throws(() => retentionCutoff(now, 2), /at least 3/);
});
test('cleanup is disabled by default and saves retain old records', async () => {
  const old = await record('2026-01-01');
  await incoming();
  assert(await one('SELECT id FROM schedules WHERE id=?', old));
});
test('enabled cleanup does not run below the storage threshold', async () => {
  const old = await record('2026-01-01');
  await run("UPDATE system_settings SET value='1' WHERE key='retention_enabled'");
  await run("UPDATE system_settings SET value='1000000000000' WHERE key='storage_budget_bytes'");
  await incoming();
  assert(await one('SELECT id FROM schedules WHERE id=?', old));
});
test('pressure removes exactly one oldest eligible schedule with attendance and retains a purge audit', async () => {
  const oldest = await record('2026-01-01'),
    next = await record('2026-02-01');
  await pressure();
  const result = await incoming();
  assert.match(result.message, /permanently removed/);
  assert.equal(await one('SELECT id FROM schedules WHERE id=?', oldest), undefined);
  assert.equal(
    await one('SELECT id FROM attendance_records WHERE schedule_id=?', oldest),
    undefined,
  );
  assert(await one('SELECT id FROM schedules WHERE id=?', next));
  assert(
    await one(
      "SELECT id FROM audit_logs WHERE target_id=? AND action='schedule.retention_purged'",
      oldest,
    ),
  );
  assert.equal((await one('SELECT count(*) n FROM schedules')).n, 2);
});
test('recent, current, future, and open-attendance records are protected', async () => {
  const protectedIds = [];
  for (const day of ['2026-11-27', '2027-02-27', '2027-04-01'])
    protectedIds.push(await record(day));
  protectedIds.push(await record('2026-01-01', 'open'));
  const eligible = await record('2026-11-26');
  await pressure();
  await incoming();
  for (const id of protectedIds) assert(await one('SELECT id FROM schedules WHERE id=?', id));
  assert.equal(await one('SELECT id FROM schedules WHERE id=?', eligible), undefined);
});
test('a new backdated record is retained and editing a record never triggers cleanup', async () => {
  const old = await record('2026-01-01');
  await pressure();
  await incoming({ work_date: '2025-01-01' });
  assert(await one("SELECT id FROM schedules WHERE work_date='2025-01-01'"));
  assert.equal(await one('SELECT id FROM schedules WHERE id=?', old), undefined);
  const retained = await record('2026-02-01');
  const row = await one("SELECT * FROM schedules WHERE work_date='2025-01-01'");
  await incoming({ id: row.id, work_date: row.work_date, start_time: '09:00', end_time: '18:00' });
  assert(await one('SELECT id FROM schedules WHERE id=?', retained));
});
test('failed saves roll back cleanup and attendance removal', async () => {
  const old = await record('2026-01-01');
  await pressure();
  await assert.rejects(
    mutate(
      { ...admin, id: 'missing-actor' },
      'schedule.save',
      { employee_id: employee, work_date: '2027-03-01', start_time: '08:00', end_time: '17:00' },
      now,
    ),
  );
  assert(await one('SELECT id FROM schedules WHERE id=?', old));
  assert(await one('SELECT id FROM attendance_records WHERE schedule_id=?', old));
  assert.equal((await one('SELECT count(*) n FROM schedules')).n, 1);
});
test('only editing accounts can enable cleanup and at least three months must be retained', async () => {
  await assert.rejects(
    mutate(
      { ...admin, role: 'monitor' },
      'settings.save',
      { grace_minutes: '5', retention_enabled: true, retention_months: '3' },
      now,
    ),
    /permission/,
  );
  await assert.rejects(
    mutate(
      admin,
      'settings.save',
      { grace_minutes: '5', retention_enabled: true, retention_months: '2' },
      now,
    ),
    /between 3 and 120/,
  );
  assert.equal(
    (await one("SELECT value FROM system_settings WHERE key='retention_enabled'")).value,
    '0',
  );
  await mutate(
    admin,
    'settings.save',
    { grace_minutes: '5', retention_enabled: true, retention_months: '3' },
    now,
  );
  assert.equal(
    (await one("SELECT value FROM system_settings WHERE key='retention_enabled'")).value,
    '1',
  );
});
