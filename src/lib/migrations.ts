import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { db, isPostgres, closeDatabase } from './db.ts';

export async function migratePostgres() {
  if (!isPostgres())
    throw new Error('Set DATABASE_URL to your PostgreSQL connection string first.');
  const pool = await db();
  if (!('connect' in pool)) throw new Error('A PostgreSQL connection is required.');
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('SELECT pg_advisory_xact_lock(791942718)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations(version TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())',
    );
    const applied = await client.query('SELECT version FROM schema_migrations WHERE version=$1', [
      '001_staffconnect',
    ]);
    if (!applied.rowCount) {
      const existing = await client.query("SELECT to_regclass('employees') existing");
      if (existing.rows[0].existing)
        throw new Error(
          'The target already contains application tables without a migration record. Use a new empty database.',
        );
      await client.query(await readFile(resolve('database/postgres/001_staffconnect.sql'), 'utf8'));
      await client.query('INSERT INTO schema_migrations(version) VALUES($1)', ['001_staffconnect']);
    }
    const monitor = await client.query('SELECT version FROM schema_migrations WHERE version=$1', [
      '002_monitor_role',
    ]);
    if (!monitor.rowCount) {
      await client.query(await readFile(resolve('database/postgres/002_monitor_role.sql'), 'utf8'));
      await client.query('INSERT INTO schema_migrations(version) VALUES($1)', ['002_monitor_role']);
    }
    const security = await client.query('SELECT version FROM schema_migrations WHERE version=$1', [
      '003_it_security',
    ]);
    if (!security.rowCount) {
      await client.query(await readFile(resolve('database/postgres/003_it_security.sql'), 'utf8'));
      await client.query('INSERT INTO schema_migrations(version) VALUES($1)', ['003_it_security']);
    }
    const deletions = await client.query('SELECT version FROM schema_migrations WHERE version=$1', [
      '004_employee_deletions',
    ]);
    if (!deletions.rowCount) {
      await client.query(
        await readFile(resolve('database/postgres/004_employee_deletions.sql'), 'utf8'),
      );
      await client.query('INSERT INTO schema_migrations(version) VALUES($1)', [
        '004_employee_deletions',
      ]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function finishMigrationCommand() {
  await closeDatabase();
}
