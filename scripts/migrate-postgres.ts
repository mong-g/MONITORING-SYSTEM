import { migratePostgres, finishMigrationCommand } from '../src/lib/migrations.ts';
try {
  await migratePostgres();
  console.log('PostgreSQL schema is ready. Existing records were not changed.');
} finally {
  await finishMigrationCommand();
}
