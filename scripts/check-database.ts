import { one, all, verifyPassword, closeDatabase, isPostgres } from '../src/lib/db.ts';
import { storageStatus } from '../src/lib/retention.ts';
try {
  if (!isPostgres()) throw new Error('Set DATABASE_URL to the Neon database to check.');
  const migration = await one(
    "SELECT version FROM schema_migrations WHERE version='001_staffconnect'",
  );
  if (!migration) throw new Error('Run npm run db:migrate first.');
  const accounts = await all('SELECT email,password_hash,role FROM users WHERE active=1');
  const sample = accounts.some(
    (a) =>
      (a.email === 'admin@onyx' && verifyPassword('adminonyx', a.password_hash)) ||
      (a.email === 'concierge@onyx' && verifyPassword('conciergeonyx', a.password_hash)),
  );
  const privileged =
    accounts.some((a) => a.role === 'admin') && accounts.some((a) => a.role === 'concierge');
  console.log(
    JSON.stringify(
      {
        connection: 'ok',
        schema: 'ready',
        admin_and_concierge_configured: privileged,
        sample_passwords_still_used: sample,
        storage: await storageStatus(),
      },
      null,
      2,
    ),
  );
  if (sample || !privileged) process.exitCode = 1;
} finally {
  await closeDatabase();
}
