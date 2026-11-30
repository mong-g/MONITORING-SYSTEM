import { mkdir, open, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { provisionDepartmentAccounts } from '../src/lib/department-accounts.ts';
import { closeDatabase, isPostgres, one } from '../src/lib/db.ts';

try {
  if (!isPostgres()) throw new Error('Set DATABASE_URL to the production Neon database first.');
  if (!(await one("SELECT version FROM schema_migrations WHERE version='002_monitor_role'")))
    throw new Error('Run npm run db:migrate before creating department accounts.');
  const directory = resolve('.local/credentials');
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const file = resolve(directory, 'onyx-accounts-' + randomUUID() + '.txt');
  const handle = await open(file, 'wx', 0o600);
  await handle.close();
  const pendingMonitors = process.argv.includes('--pending-monitors');
  const result = await provisionDepartmentAccounts(
    async (accounts) => {
      await writeFile(
        file,
        [
          'ONYX StaffConnect — private temporary credentials',
          'Keep this file private. Never commit it, upload it, or share it as a group.',
          'Give each department only its own login. Only IT can change account passwords.',
          'Admin, Concierge and Marketing can manage the system. Marketing has the Admin role. IT manages passwords and department removal; remaining departments have read-only access to published company schedules and attendance.',
          pendingMonitors
            ? 'Department monitoring logins remain disabled until the updated deployment is verified.'
            : 'Department monitoring logins are enabled.',
          '',
          ...accounts.flatMap((a) => [
            a.name + ' (' + a.role + ')',
            'Login: ' + a.email,
            'Temporary password: ' + a.password,
            '',
          ]),
        ].join('\n'),
        { mode: 0o600 },
      );
    },
    { pendingMonitors },
  );
  console.log(
    JSON.stringify(
      {
        ...result,
        monitors_pending_deployment: pendingMonitors,
        credentials_file: file,
        passwords_printed: false,
      },
      null,
      2,
    ),
  );
} catch (error) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  console.error(
    code
      ? 'Account setup failed (' + code + '). No passwords were printed.'
      : error instanceof Error
        ? error.message
        : 'Account setup failed.',
  );
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
