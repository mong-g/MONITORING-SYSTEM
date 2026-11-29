import { one, all, verifyPassword, closeDatabase, isPostgres } from '../src/lib/db.ts';
import { storageStatus } from '../src/lib/retention.ts';
try {
  if (!isPostgres()) throw new Error('Set DATABASE_URL to the Neon database to check.');
  const applied = new Set(
    (await all('SELECT version FROM schema_migrations')).map((row) => row.version),
  );
  const schemaReady = [
    '001_staffconnect',
    '002_monitor_role',
    '003_it_security',
    '004_employee_deletions',
  ].every((version) => applied.has(version));
  if (!schemaReady) throw new Error('Run npm run db:migrate before using this deployment.');
  const accounts = await all('SELECT email,password_hash,role FROM users WHERE active=1');
  const sample = accounts.some(
    (a) =>
      (a.role === 'admin' && verifyPassword('adminonyx', a.password_hash)) ||
      (a.role === 'concierge' && verifyPassword('conciergeonyx', a.password_hash)),
  );
  const privileged =
    accounts.some((a) => a.role === 'admin') && accounts.some((a) => a.role === 'concierge');
  const itConfigured = accounts.some((a) => a.role === 'it');
  const legacyIds = Number(
    (await one("SELECT count(*) n FROM employees WHERE active=1 AND code !~ '^[0-9]{8}$'")).n,
  );
  console.log(
    JSON.stringify(
      {
        connection: 'ok',
        schema: 'ready',
        admin_and_concierge_configured: privileged,
        it_security_configured: itConfigured,
        employee_ids_requiring_correction: legacyIds,
        sample_passwords_still_used: sample,
        storage: await storageStatus(),
      },
      null,
      2,
    ),
  );
  if (sample || !privileged || !itConfigured || legacyIds) process.exitCode = 1;
} catch (error) {
  const safeMessages = [
    'Set DATABASE_URL to the Neon database to check.',
    'Run npm run db:migrate before using this deployment.',
  ];
  console.error(
    error instanceof Error && safeMessages.includes(error.message)
      ? error.message
      : 'Database readiness check failed. Verify the private connection settings, connectivity, and migrations.',
  );
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
