import { initializeDefaults } from '../src/lib/bootstrap.ts';
import { closeDatabase } from '../src/lib/db.ts';
try {
  await initializeDefaults();
  console.log(
    'Empty departments, leave types, and shift templates initialized. No sample accounts or employees were created.',
  );
} finally {
  await closeDatabase();
}
