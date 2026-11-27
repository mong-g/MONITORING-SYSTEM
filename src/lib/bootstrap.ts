import { randomUUID } from 'node:crypto';
import { one, run, transaction } from './db.ts';
import { DEFAULT_DEPARTMENTS, DEFAULT_LEAVE_TYPES, DEFAULT_SHIFTS } from './defaults.ts';

export async function initializeDefaults() {
  await transaction(async () => {
    if (!(await one('SELECT id FROM departments LIMIT 1')))
      for (const name of DEFAULT_DEPARTMENTS)
        await run('INSERT INTO departments VALUES(?,?,1)', randomUUID(), name);
    if (!(await one('SELECT id FROM leave_types LIMIT 1')))
      for (const name of DEFAULT_LEAVE_TYPES)
        await run('INSERT INTO leave_types VALUES(?,?,1)', randomUUID(), name);
    if (!(await one('SELECT id FROM shift_templates LIMIT 1')))
      for (const [name, start, end] of DEFAULT_SHIFTS)
        await run('INSERT INTO shift_templates VALUES(?,?,?,?,60)', randomUUID(), name, start, end);
  });
}
