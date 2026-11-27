import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { Pool } from 'pg';

export async function configureTestDatabase(prefix: string) {
  process.env.VERCEL = '';
  process.env.DATABASE_PATH = resolve('.local/' + prefix + '-' + randomUUID() + '.sqlite');
  // Never inherit the application's DATABASE_URL for tests.
  const testUrl = process.env.TEST_DATABASE_URL;
  process.env.DATABASE_URL = '';
  if (!testUrl) return;
  const url = new URL(testUrl);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
    throw new Error('PostgreSQL tests require an isolated loopback test server.');
  const pool = new Pool({ connectionString: testUrl });
  const schema = 'test_' + randomUUID().replaceAll('-', '');
  try {
    await pool.query(`CREATE SCHEMA "${schema}"`);
  } finally {
    await pool.end();
  }
  url.searchParams.set('options', '-csearch_path=' + schema + ',public');
  process.env.DATABASE_URL = url.toString();
  const { migratePostgres } = await import('../src/lib/migrations.ts');
  await migratePostgres();
}
