import type { DatabaseSync } from 'node:sqlite';
import { Pool, types, type PoolClient } from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import { AsyncLocalStorage } from 'node:async_hooks';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
types.setTypeParser(1082, (value) => value);
types.setTypeParser(1184, (value) => new Date(value).toISOString());
types.setTypeParser(20, (value) => (Number.isSafeInteger(Number(value)) ? Number(value) : value));
const globalDb = globalThis as unknown as {
  onyxDb?: DatabaseSync;
  onyxPool?: Pool;
  onyxContext?: AsyncLocalStorage<PoolClient | DatabaseSync>;
  onyxSqliteQueue?: Promise<void>;
};
const context = (globalDb.onyxContext ||= new AsyncLocalStorage<PoolClient | DatabaseSync>());
export function isPostgres() {
  return Boolean(process.env.DATABASE_URL);
}
export async function db(): Promise<DatabaseSync | Pool> {
  if (isPostgres()) {
    if (!globalDb.onyxPool) {
      const url = new URL(process.env.DATABASE_URL!);
      if (!['postgres:', 'postgresql:'].includes(url.protocol))
        throw new Error('DATABASE_URL must be a PostgreSQL URL.');
      const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (!local) {
        // Verify the certificate and hostname. Never silently accept an unverified cloud certificate.
        url.searchParams.delete('sslmode');
        url.searchParams.delete('channel_binding');
      }
      const pool = new Pool({
        connectionString: url.toString(),
        max: 3,
        connectionTimeoutMillis: 15000,
        idleTimeoutMillis: 5000,
        statement_timeout: 12000,
        idle_in_transaction_session_timeout: 15000,
        allowExitOnIdle: true,
        ...(local ? {} : { ssl: { rejectUnauthorized: true } }),
      });
      pool.on('error', () => console.error('A database connection closed unexpectedly.'));
      if (process.env.VERCEL) attachDatabasePool(pool);
      globalDb.onyxPool = pool;
    }
    return globalDb.onyxPool;
  }
  if (process.env.VERCEL)
    throw new Error(
      'Configure DATABASE_URL before deploying to Vercel. Local SQLite storage is disabled on Vercel.',
    );
  if (globalDb.onyxDb) return globalDb.onyxDb;
  const path = resolve(
    /* turbopackIgnore: true */ process.env.DATABASE_PATH || '.local/staffconnect.sqlite',
  );
  mkdirSync(dirname(path), { recursive: true });
  const { DatabaseSync } = await import('node:sqlite');
  if (globalDb.onyxDb) return globalDb.onyxDb;
  const d = new DatabaseSync(path);
  d.exec('PRAGMA foreign_keys=OFF; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
  d.exec('BEGIN IMMEDIATE');
  try {
    for (const migration of [
      '001_sqlite.sql',
      '002_department_rosters.sql',
      '003_day_off_work_dates.sql',
      '004_retention_settings.sql',
      '007_employee_deletions.sql',
    ])
      d.exec(readFileSync(resolve(process.cwd(), 'database/migrations', migration), 'utf8'));
    for (const [role, file] of [
      ['monitor', '005_monitor_role.sql'],
      ['it', '006_it_security.sql'],
    ]) {
      const userSchema = d.prepare("SELECT sql FROM sqlite_schema WHERE name='users'").get() as {
        sql: string;
      };
      if (!userSchema.sql.includes("'" + role + "'"))
        d.exec(readFileSync(resolve(process.cwd(), 'database/migrations', file), 'utf8'));
    }
    if (d.prepare('PRAGMA foreign_key_check').all().length)
      throw new Error(
        'Database migration found invalid foreign-key references. No changes were saved.',
      );
    d.exec('COMMIT');
    d.exec('PRAGMA foreign_keys=ON');
  } catch (error) {
    d.exec('ROLLBACK');
    d.close();
    throw error;
  }
  globalDb.onyxDb = d;
  return d;
}
// Query parameters stay separate from SQL, including literal question marks in quoted text.
export function postgresSql(sql: string) {
  let quote = '',
    index = 0,
    result = '';
  for (let i = 0; i < sql.length; i++) {
    const char = sql[i];
    if (quote) {
      result += char;
      if (char === quote) {
        if (sql[i + 1] === quote) result += sql[++i];
        else quote = '';
      }
    } else if (char === "'" || char === '"') {
      quote = char;
      result += char;
    } else result += char === '?' ? '$' + ++index : char;
  }
  return result;
}
async function sqliteExclusive<T>(work: () => Promise<T>): Promise<T> {
  const previous = globalDb.onyxSqliteQueue || Promise.resolve();
  let release!: () => void;
  globalDb.onyxSqliteQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await work();
  } finally {
    release();
  }
}
async function query(sql: string, params: any[], write: boolean): Promise<any> {
  const connection = context.getStore() || (await db());
  if ('query' in connection) {
    const result = await connection.query(postgresSql(sql), params);
    return write ? { changes: result.rowCount || 0 } : result.rows;
  }
  const work = async () =>
    write
      ? connection.prepare(sql).run(...params)
      : connection
          .prepare(sql)
          .all(...params)
          .map((row) => ({ ...row }));
  return context.getStore() ? work() : sqliteExclusive(work);
}
export async function all(sql: string, ...params: any[]): Promise<any[]> {
  return query(sql, params, false);
}
export async function one(sql: string, ...params: any[]): Promise<any> {
  return (await all(sql, ...params))[0];
}
export async function run(sql: string, ...params: any[]): Promise<{ changes: number | bigint }> {
  return query(sql, params, true);
}
export async function transaction<T>(fn: () => Promise<T>): Promise<T> {
  if (context.getStore()) return fn();
  const database = await db();
  if ('connect' in database) {
    for (let attempt = 0; ; attempt++) {
      const client = await database.connect();
      try {
        await client.query('BEGIN ISOLATION LEVEL SERIALIZABLE');
        const result = await context.run(client, fn);
        await client.query('COMMIT');
        return result;
      } catch (error) {
        await client.query('ROLLBACK');
        if (attempt < 2 && ['40001', '40P01'].includes((error as any).code)) continue;
        throw error;
      } finally {
        client.release();
      }
    }
  }
  return sqliteExclusive(async () => {
    database.exec('BEGIN IMMEDIATE');
    try {
      const result = await context.run(database, fn);
      database.exec('COMMIT');
      return result;
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }
  });
}
export async function closeDatabase() {
  if (globalDb.onyxPool) {
    await globalDb.onyxPool.end();
    delete globalDb.onyxPool;
  }
  if (globalDb.onyxDb) {
    globalDb.onyxDb.close();
    delete globalDb.onyxDb;
  }
}
export function hashPassword(password: string) {
  const salt = randomBytes(16).toString('hex');
  return salt + ':' + scryptSync(password, salt, 64).toString('hex');
}
export function verifyPassword(password: string, stored: string) {
  if (
    typeof password !== 'string' ||
    password.length > 256 ||
    typeof stored !== 'string' ||
    !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(stored)
  )
    return false;
  const [salt, hash] = stored.split(':');
  const supplied = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}
export function tokenHash(token: string) {
  return createHash('sha256').update(token).digest('hex');
}
