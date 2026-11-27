import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { randomUUID } from 'node:crypto';
import { hashPassword, one, run, closeDatabase } from '../src/lib/db.ts';
const role = process.argv.includes('--it')
  ? 'it'
  : process.argv.includes('--concierge')
    ? 'concierge'
    : 'admin';
if (await one('SELECT id FROM users WHERE role=? AND active=1', role))
  throw Error(
    'An active account for this role already exists. Use the administrator portal to manage accounts.',
  );
const prompt = createInterface({ input: stdin, output: stdout });
try {
  const name = (await prompt.question(role + ' full name: ')).trim();
  const email = (await prompt.question(role + ' email: ')).trim().toLowerCase();
  if (!name || name.length > 160 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
    throw Error('Enter a valid name and email.');
  prompt.close();
  if (!stdin.isTTY) throw Error('Use an interactive terminal for secure password entry.');
  const password = await new Promise<string>((resolve, reject) => {
    stdout.write(role + ' password (hidden): ');
    stdin.setRawMode(true);
    stdin.resume();
    let value = '';
    function done() {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
      stdout.write('\n');
    }
    function onData(chunk: Buffer) {
      for (const ch of chunk.toString('utf8')) {
        if (ch === '\u0003') {
          done();
          reject(Error('Cancelled.'));
          return;
        }
        if (ch === '\r' || ch === '\n') {
          done();
          resolve(value);
          return;
        }
        if (ch === '\u007f' || ch === '\b') value = value.slice(0, -1);
        else if (ch >= ' ' && value.length < 256) value += ch;
      }
    }
    stdin.on('data', onData);
  });
  if (!password.trim()) throw Error('Password cannot be blank.');
  await run(
    'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
    randomUUID(),
    email,
    hashPassword(password),
    role,
    null,
    name,
  );
  console.log(role + ' created. Sign in through your StaffConnect login page.');
} finally {
  prompt.close();
  await closeDatabase();
}
