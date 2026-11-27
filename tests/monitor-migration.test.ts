import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { readFileSync, mkdirSync } from 'node:fs';
import { resolve } from 'node:path';

process.env.DATABASE_URL = '';
process.env.VERCEL = '';
process.env.DATABASE_PATH = resolve('.local/old-roles-' + randomUUID() + '.sqlite');
mkdirSync(resolve('.local'), { recursive: true });
const old = new DatabaseSync(process.env.DATABASE_PATH);
old.exec(readFileSync('database/migrations/001_sqlite.sql', 'utf8'));
old.exec(`INSERT INTO users VALUES('admin','admin@test.example','preserved-hash','admin',NULL,'Original Admin',1,0);
INSERT INTO sessions VALUES('preserved-token','admin','2030-01-01T00:00:00Z');
INSERT INTO audit_logs VALUES('audit','admin','original.action','admin',NULL,NULL,'','2026-01-01T00:00:00Z');`);
old.close();
const { all, one, run, closeDatabase } = await import('../src/lib/db.ts');

test('upgrading an existing SQLite database preserves accounts, sessions, audit history and foreign keys', async () => {
  assert.equal(
    (await one("SELECT password_hash FROM users WHERE id='admin'")).password_hash,
    'preserved-hash',
  );
  assert.equal(
    (await one("SELECT user_id FROM sessions WHERE token_hash='preserved-token'")).user_id,
    'admin',
  );
  assert.equal((await one("SELECT user_id FROM audit_logs WHERE id='audit'")).user_id, 'admin');
  await run("INSERT INTO users VALUES('monitor','it@onyx','private-hash','monitor',NULL,'IT',1,1)");
  assert.equal((await one("SELECT role FROM users WHERE id='monitor'")).role, 'monitor');
  assert.deepEqual(await all('PRAGMA foreign_key_check'), []);
  await assert.rejects(
    run("INSERT INTO sessions VALUES('invalid','missing-user','2030-01-01')"),
    /FOREIGN KEY/,
  );
  await assert.rejects(run("DELETE FROM audit_logs WHERE id='audit'"), /immutable/);
  await closeDatabase();
  assert.equal((await one('SELECT count(*) n FROM users')).n, 2);
  assert.equal((await one('PRAGMA foreign_keys')).foreign_keys, 1);
});
