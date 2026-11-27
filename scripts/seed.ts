import { randomUUID } from 'node:crypto';
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { db, one, run, transaction, hashPassword } from '../src/lib/db.ts';
import { DEFAULT_DEPARTMENTS, DEFAULT_LEAVE_TYPES, DEFAULT_SHIFTS } from '../src/lib/defaults.ts';
if (process.env.NODE_ENV === 'production' || process.env.DATABASE_URL)
  throw new Error('Local sample account setup is disabled in production.');
await db();
if (await one('SELECT id FROM users LIMIT 1')) {
  console.log('Database already has accounts. No records were changed.');
  process.exit(0);
}
const credentials: string[] = [];
await transaction(async () => {
  for (const name of DEFAULT_DEPARTMENTS)
    await run('INSERT INTO departments VALUES(?,?,1)', randomUUID(), name);
  for (const [email, name, role, password] of [
    ['admin@onyx', 'Administrator', 'admin', 'adminonyx'],
    ['concierge@onyx', 'Concierge', 'concierge', 'conciergeonyx'],
  ]) {
    await run(
      'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
      randomUUID(),
      email,
      hashPassword(password),
      role,
      null,
      name,
    );
    credentials.push(`${role.padEnd(10)} ${email.padEnd(36)} ${password}`);
  }
  for (const name of DEFAULT_LEAVE_TYPES)
    await run('INSERT INTO leave_types VALUES(?,?,1)', randomUUID(), name);
  for (const [name, start, end] of DEFAULT_SHIFTS)
    await run('INSERT INTO shift_templates VALUES(?,?,?,?,60)', randomUUID(), name, start, end);
});
const credentialsDirectory = dirname(
  resolve(process.env.DATABASE_PATH || '.local/staffconnect.sqlite'),
);
mkdirSync(credentialsDirectory, { recursive: true });
writeFileSync(
  resolve(credentialsDirectory, 'demo-credentials.txt'),
  `ONYX StaffConnect - LOCAL SAMPLE ACCOUNTS\nGenerated ${new Date().toISOString()}\nEmployees are added manually. No fictional employee records are created.\n\n${credentials.join('\n')}\n`,
  { mode: 0o600 },
);
console.log(
  `Initialized ${DEFAULT_DEPARTMENTS.length} departments and two local sample accounts. Employee, schedule, attendance, and leave records are empty.`,
);
