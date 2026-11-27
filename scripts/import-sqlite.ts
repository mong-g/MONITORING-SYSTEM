import { importSqlite } from '../src/lib/import-sqlite.ts';
import { closeDatabase } from '../src/lib/db.ts';
try {
  console.log(
    JSON.stringify(
      await importSqlite(
        process.env.SQLITE_IMPORT_PATH || process.env.DATABASE_PATH || '.local/staffconnect.sqlite',
      ),
      null,
      2,
    ),
  );
} finally {
  await closeDatabase();
}
