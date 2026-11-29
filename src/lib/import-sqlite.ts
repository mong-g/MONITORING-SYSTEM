import { DatabaseSync, backup } from 'node:sqlite';
import { mkdir } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { all, one, run, transaction, isPostgres, verifyPassword } from './db.ts';

const TABLES = [
  'departments',
  'employees',
  'users',
  'employee_deletions',
  'shift_templates',
  'schedules',
  'attendance_records',
  'leave_types',
  'leave_requests',
  'department_rosters',
  'audit_logs',
  'system_settings',
] as const;
const TIMESTAMPS = new Set([
  'starts_at',
  'ends_at',
  'created_at',
  'updated_at',
  'submitted_at',
  'reviewed_at',
  'time_in',
  'time_out',
  'verified_at',
  'scheduled_start',
  'scheduled_end',
  'deleted_at',
]);
function canonical(row: Record<string, any>) {
  return JSON.stringify(
    Object.fromEntries(
      Object.entries(row)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, value]) => [
          key,
          value !== null && TIMESTAMPS.has(key) ? new Date(value).toISOString() : value,
        ]),
    ),
  );
}
export async function importSqlite(
  sourceFile: string,
  backupDirectory = resolve('.local/backups'),
) {
  if (!isPostgres())
    throw new Error('Set DATABASE_URL to an empty migrated PostgreSQL database first.');
  const source = new DatabaseSync(resolve(sourceFile), { readOnly: true });
  let snapshotFile: string;
  try {
    const check = source.prepare('PRAGMA quick_check').get() as any;
    if (check.quick_check !== 'ok' || source.prepare('PRAGMA foreign_key_check').all().length)
      throw new Error('Source database integrity check failed. No records were transferred.');
    const accounts = source.prepare('SELECT email,password_hash FROM users').all();
    for (const account of accounts)
      if (
        (account.email === 'admin@onyx' &&
          verifyPassword('adminonyx', String(account.password_hash))) ||
        (account.email === 'concierge@onyx' &&
          verifyPassword('conciergeonyx', String(account.password_hash)))
      )
        throw new Error(
          'Change both sample account passwords in your local StaffConnect app before importing employee data to the cloud.',
        );
    snapshotFile = resolve(backupDirectory, 'before-neon-' + randomUUID() + '.sqlite');
    await mkdir(dirname(snapshotFile), { recursive: true });
    await backup(source, snapshotFile);
  } finally {
    source.close();
  }
  const copy = new DatabaseSync(snapshotFile!, { readOnly: true });
  try {
    return await transaction(async () => {
      for (const table of TABLES.filter((t) => t !== 'system_settings'))
        if ((await one(`SELECT count(*) n FROM "${table}"`)).n)
          throw new Error(
            'Target database is not empty. Import was cancelled; no existing records were overwritten.',
          );
      const counts: Record<string, number> = {};
      for (const table of TABLES) {
        const rows =
          table === 'employee_deletions' &&
          !copy.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name=?").get(table)
            ? []
            : (copy.prepare(`SELECT * FROM "${table}"`).all() as Record<string, any>[]);
        for (const row of rows) {
          if (table === 'system_settings' && row.key === 'retention_enabled') row.value = '0';
          const keys = Object.keys(row);
          const columns = keys.map((k) => '"' + k.replaceAll('"', '""') + '"').join(',');
          await run(
            `INSERT INTO "${table}"(${columns}) VALUES(${keys.map(() => '?').join(',')})` +
              (table === 'system_settings'
                ? ' ON CONFLICT(key) DO UPDATE SET value=excluded.value'
                : ''),
            ...keys.map((k) => row[k]),
          );
        }
        const actual = await all(`SELECT * FROM "${table}"`);
        if (table !== 'system_settings') {
          if (
            actual.length !== rows.length ||
            JSON.stringify(actual.map(canonical).sort()) !==
              JSON.stringify(rows.map(canonical).sort())
          )
            throw new Error(
              'Import verification failed for ' + table + '. The transfer was rolled back.',
            );
        } else {
          for (const expected of rows)
            if (!actual.some((row) => canonical(row) === canonical(expected)))
              throw new Error('Settings verification failed. Transfer rolled back.');
        }
        counts[table] = rows.length;
      }
      await run("UPDATE system_settings SET value='0' WHERE key='retention_enabled'");
      // Sessions and login attempts deliberately do not transfer; everyone signs in afresh.
      return { verified: true, counts, backup_file: snapshotFile, retention_enabled: false };
    });
  } finally {
    copy.close();
  }
}
