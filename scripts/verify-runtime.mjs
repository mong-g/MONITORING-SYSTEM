import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, openSync, closeSync } from 'node:fs';
import { resolve } from 'node:path';

const directory = resolve('.local', 'runtime-' + randomUUID());
mkdirSync(directory, { recursive: true });
const port = process.env.RUNTIME_TEST_PORT || '3107';
if (!/^\d{4,5}$/.test(port)) throw new Error('Choose a valid test port.');
const base = `http://127.0.0.1:${port}`;
const env = {
  ...process.env,
  DATABASE_URL: '',
  VERCEL: '',
  COOKIE_SECURE: 'false',
  APP_ORIGIN: base,
  DATABASE_PATH: resolve(directory, 'test.sqlite'),
  RUNTIME_TEST_FIXTURE: '1',
  RUNTIME_TEST_DIRECTORY: directory,
  SMOKE_URL: base,
  SMOKE_PRODUCTION: 'true',
  SMOKE_CREDENTIALS_FILE: resolve(directory, 'credentials.json'),
};
writeFileSync(
  resolve(directory, 'preview.env'),
  [
    'DATABASE_URL=""',
    'VERCEL=""',
    'COOKIE_SECURE=false',
    `DATABASE_PATH=${JSON.stringify(env.DATABASE_PATH.replaceAll('\\', '/'))}`,
    `APP_ORIGIN=${base}`,
  ].join('\n'),
  { mode: 0o600 },
);
writeFileSync('.local/runtime-latest.json', JSON.stringify({ directory, port, base }));
async function run(args) {
  const child = spawn(process.execPath, args, { env, stdio: 'inherit', windowsHide: true });
  await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code) =>
      code === 0 ? resolve() : reject(new Error(`Runtime check exited with code ${code}.`)),
    );
  });
}
await run(['--experimental-strip-types', 'scripts/prepare-runtime-test.ts']);
const log = openSync(resolve(directory, 'server.log'), 'a');
const server = spawn(
  process.execPath,
  ['node_modules/next/dist/bin/next', 'start', '--hostname', '127.0.0.1', '--port', port],
  { env, stdio: ['ignore', log, log], windowsHide: true },
);
let serverError;
server.on('error', (error) => {
  serverError = error;
});
try {
  let ready = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    if (serverError) throw serverError;
    if (server.exitCode !== null) throw new Error('The test server stopped before becoming ready.');
    try {
      ready = (await fetch(base + '/login', { signal: AbortSignal.timeout(1500) })).ok;
    } catch {}
    if (ready) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  if (!ready) throw new Error('The test server did not become ready.');
  await run(['scripts/smoke.mjs']);
} finally {
  server.kill();
  await new Promise((resolve) =>
    server.exitCode !== null ? resolve() : server.once('exit', resolve),
  );
  closeSync(log);
}
