import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { configureTestDatabase } from './database-fixture.ts';
await configureTestDatabase('postgres');
const { one, run, hashPassword, postgresSql, isPostgres } = await import('../src/lib/db.ts');
const { migratePostgres } = await import('../src/lib/migrations.ts');
const { importSqlite } = await import('../src/lib/import-sqlite.ts');
const { mutate } = await import('../src/lib/service.ts');
const department = randomUUID(),
  admin = randomUUID(),
  employee = randomUUID(),
  schedule = randomUUID();
function sourceDatabase(samplePassword = false) {
  const file = resolve('.local', 'source-import-' + randomUUID() + '.sqlite');
  mkdirSync(resolve('.local'), { recursive: true });
  const d = new DatabaseSync(file);
  d.exec('PRAGMA foreign_keys=ON');
  for (const m of [
    '001_sqlite.sql',
    '002_department_rosters.sql',
    '003_day_off_work_dates.sql',
    '004_retention_settings.sql',
  ])
    d.exec(readFileSync('database/migrations/' + m, 'utf8'));
  d.prepare('INSERT INTO departments VALUES(?,?,1)').run(department, 'Import Testing');
  d.prepare('INSERT INTO employees VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(
    employee,
    'IMPORT-001',
    'Import',
    'Employee',
    department,
    'Staff',
    'import@test.example',
    '',
    '2026-01-01',
    1,
    '2026-01-01T00:00:00.000Z',
  );
  d.prepare('INSERT INTO users VALUES(?,?,?,?,?,?,1,0)').run(
    admin,
    samplePassword ? 'admin@onyx' : 'import-admin@test.example',
    hashPassword(samplePassword ? 'adminonyx' : 'Strong migration test password'),
    'admin',
    null,
    'Import Admin',
  );
  d.prepare('INSERT INTO schedules VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(
    schedule,
    employee,
    '2026-01-01',
    'Office Shift',
    '2026-01-01T00:00:00.000Z',
    '2026-01-01T09:00:00.000Z',
    60,
    'work',
    'published',
    'Imported history',
    admin,
    '2026-01-01T00:00:00.000Z',
  );
  d.prepare('INSERT INTO attendance_records VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(
    randomUUID(),
    schedule,
    employee,
    '2026-01-01T00:00:00.000Z',
    '2026-01-01T09:00:00.000Z',
    'present',
    'admin',
    admin,
    '2026-01-01T09:00:00.000Z',
    '',
    '2026-01-01T00:00:00.000Z',
    '2026-01-01T09:00:00.000Z',
  );
  d.prepare('INSERT INTO audit_logs VALUES(?,?,?,?,?,?,?,?)').run(
    randomUUID(),
    admin,
    'schedule.saved',
    schedule,
    null,
    '{"sample":"history"}',
    '',
    '2026-01-01T00:00:00.000Z',
  );
  d.prepare("UPDATE system_settings SET value='1' WHERE key='retention_enabled'").run();
  d.close();
  return file;
}
test('SQL placeholders preserve quoted question marks', () => {
  assert.equal(
    postgresSql("SELECT '?' literal, x FROM t WHERE id=? AND note='it''s ?'"),
    "SELECT '?' literal, x FROM t WHERE id=$1 AND note='it''s ?'",
  );
});
test(
  'PostgreSQL migration is repeatable without creating accounts',
  { skip: !isPostgres() },
  async () => {
    await migratePostgres();
    await migratePostgres();
    assert(await one("SELECT version FROM schema_migrations WHERE version='002_monitor_role'"));
    assert(
      await one("SELECT version FROM schema_migrations WHERE version='004_employee_deletions'"),
    );
    assert.equal((await one('SELECT count(*) n FROM users')).n, 0);
  },
);
test(
  'SQLite import verifies every persistent record and disables retention without transferring sessions',
  { skip: !isPostgres() },
  async () => {
    const result = await importSqlite(sourceDatabase());
    assert.equal(result.verified, true);
    assert.equal(result.counts.schedules, 1);
    assert.equal(result.counts.attendance_records, 1);
    assert.equal(
      (await one('SELECT remarks FROM schedules WHERE id=?', schedule)).remarks,
      'Imported history',
    );
    assert.equal(
      (await one("SELECT value FROM system_settings WHERE key='retention_enabled'")).value,
      '0',
    );
    assert.equal((await one('SELECT count(*) n FROM sessions')).n, 0);
    assert.equal((await one('SELECT count(*) n FROM audit_logs')).n, 1);
  },
);
test(
  'import refuses nonempty targets and known sample credentials',
  { skip: !isPostgres() },
  async () => {
    await assert.rejects(importSqlite(sourceDatabase()), /not empty/);
    await assert.rejects(
      importSqlite(sourceDatabase(true)),
      /Change both sample account passwords/,
    );
    assert.equal((await one('SELECT count(*) n FROM schedules')).n, 1);
  },
);
test(
  'concurrent PostgreSQL scheduling accepts at most one overlapping assignment',
  { skip: !isPostgres() },
  async () => {
    const values = {
      employee_id: employee,
      work_date: '2027-01-01',
      start_time: '08:00',
      end_time: '17:00',
    };
    const user = { id: admin, role: 'admin', must_change: 0 };
    const results = await Promise.allSettled([
      mutate(user, 'schedule.save', values),
      mutate(user, 'schedule.save', values),
    ]);
    assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
    assert.equal((await one("SELECT count(*) n FROM schedules WHERE work_date='2027-01-01'")).n, 1);
  },
);
