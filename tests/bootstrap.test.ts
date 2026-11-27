import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_DEPARTMENTS } from '../src/lib/defaults.ts';
import { verifyPassword } from '../src/lib/db.ts';

test('setup starts with configured empty departments and preserves manually added employees on rerun', () => {
  const directory = resolve('.local', 'bootstrap-test-' + randomUUID());
  mkdirSync(directory, { recursive: true });
  const path = resolve(directory, 'staffconnect.sqlite');
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DATABASE_URL: '',
    DATABASE_PATH: path,
    NODE_ENV: 'test',
    VERCEL: '',
  };
  const seed = () => {
    const result = spawnSync(process.execPath, ['--experimental-strip-types', 'scripts/seed.ts'], {
      env,
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr);
  };
  seed();
  const d = new DatabaseSync(path);
  try {
    assert.deepEqual(
      d
        .prepare('SELECT name FROM departments ORDER BY name')
        .all()
        .map((row) => row.name),
      [...DEFAULT_DEPARTMENTS].sort(),
    );
    for (const table of ['employees', 'schedules', 'attendance_records', 'leave_requests'])
      assert.equal(d.prepare(`SELECT count(*) n FROM ${table}`).get()?.n, 0);
    assert.equal(d.prepare('SELECT count(*) n FROM users').get()?.n, 2);
    for (const [email, password] of [
      ['admin@onyx', 'adminonyx'],
      ['concierge@onyx', 'conciergeonyx'],
    ]) {
      const u = d.prepare('SELECT password_hash FROM users WHERE email=?').get(email);
      assert(verifyPassword(password, String(u?.password_hash)));
    }
    const credentials = readFileSync(resolve(directory, 'demo-credentials.txt'), 'utf8');
    assert(credentials.includes('admin@onyx'));
    assert(!credentials.includes('employee   '));
    const result = spawnSync(
      process.execPath,
      [
        '--experimental-strip-types',
        '--input-type=module',
        '-e',
        `
      import {one} from './src/lib/db.ts';
      import {mutate} from './src/lib/service.ts';
      const admin=await one("SELECT * FROM users WHERE role='admin'");
      const department=await one("SELECT id FROM departments WHERE name='IT'");
      await mutate(admin,'employee.save',{code:'MANUAL-001',first_name:'Manual',last_name:'Entry',email:'manual@company.example',department_id:department.id,position:'Technician',hired_on:'2026-11-24'});
    `,
      ],
      { env, encoding: 'utf8' },
    );
    assert.equal(result.status, 0, result.stderr);
    seed();
    assert.equal(d.prepare('SELECT count(*) n FROM employees').get()?.n, 1);
    assert.equal(
      d.prepare("SELECT first_name FROM employees WHERE code='MANUAL-001'").get()?.first_name,
      'Manual',
    );
    assert.equal(
      d.prepare('SELECT count(*) n FROM departments').get()?.n,
      DEFAULT_DEPARTMENTS.length,
    );
  } finally {
    d.close();
  }
});
