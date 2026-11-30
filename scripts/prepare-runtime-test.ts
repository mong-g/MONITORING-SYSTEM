import { randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';

const directory = resolve(process.env.RUNTIME_TEST_DIRECTORY || '.local/invalid');
if (
  process.env.RUNTIME_TEST_FIXTURE !== '1' ||
  process.env.DATABASE_URL ||
  !directory.startsWith(resolve('.local/runtime-')) ||
  resolve(process.env.DATABASE_PATH || '') !== resolve(directory, 'test.sqlite') ||
  dirname(resolve(process.env.SMOKE_CREDENTIALS_FILE || '')) !== directory
)
  throw new Error('An isolated runtime test directory and SQLite database are required.');

const { provisionDepartmentAccounts } = await import('../src/lib/department-accounts.ts');
const { mutate } = await import('../src/lib/service.ts');
const { one, run, closeDatabase } = await import('../src/lib/db.ts');
const { today } = await import('../src/lib/domain.ts');
const { companyCutoff, rosterDates } = await import('../src/lib/roster.ts');
const { REQUIRED_SHIFTS } = await import('../src/lib/schedule-coverage.ts');
const credentials: { email: string; password: string; role: string }[] = [];
try {
  await provisionDepartmentAccounts(async (created) => {
    credentials.push(...created);
  });
  const admin = await one("SELECT * FROM users WHERE role='admin'");
  const department = await one("SELECT id FROM departments WHERE name='IT'");
  const email = 'employee@runtime.test';
  await mutate(admin, 'employee.save', {
    code: '00123456',
    first_name: 'Runtime',
    last_name: 'Employee',
    email,
    department_id: department.id,
    position: 'Tester',
    hired_on: today(),
  });
  const employee = await one('SELECT id FROM employees WHERE email=?', email);
  await mutate(admin, 'schedule.save', {
    employee_id: employee.id,
    work_date: today(),
    start_time: '00:00',
    end_time: '23:59',
    name: 'Runtime Test Shift',
    state: 'published',
    type: 'work',
  });
  // Disposable rows exercise pagination and responsive tables without live employee data.
  const coverageEmployees: string[] = [];
  for (let index = 1; index <= 19; index++) {
    const id = randomUUID();
    if (index <= 3) coverageEmployees.push(id);
    await run(
      'INSERT INTO employees VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      id,
      String(10000000 + index),
      'Preview',
      'Employee',
      department.id,
      'Tester',
      `preview-${index}@runtime.test`,
      '',
      today(),
      1,
      new Date().toISOString(),
    );
  }
  const cutoff = companyCutoff(today());
  for (const day of rosterDates(cutoff.start, cutoff.days))
    for (const [index, shift] of REQUIRED_SHIFTS.entries())
      await mutate(admin, 'schedule.save', {
        employee_id: coverageEmployees[index],
        work_date: day,
        start_time: shift.start,
        end_time: shift.end,
        name: `Runtime Coverage ${shift.key}`,
        state: 'published',
        type: 'work',
      });
  writeFileSync(process.env.SMOKE_CREDENTIALS_FILE!, JSON.stringify(credentials), {
    mode: 0o600,
    flag: 'wx',
  });
  console.log('Created isolated runtime test records.');
} finally {
  await closeDatabase();
}
