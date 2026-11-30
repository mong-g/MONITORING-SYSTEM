import { configureTestDatabase } from './database-fixture.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
await configureTestDatabase('roster-order');
const { run, one, hashPassword } = await import('../src/lib/db.ts');
const { mutate, snapshot } = await import('../src/lib/service.ts');
const { printScheduleData, renderPrintSchedule } = await import('../src/lib/print-schedule.ts');
const { sortRosterEmployees, moveRosterEmployee, mergeRosterOrder, parseRosterOrder } =
  await import('../src/lib/roster.ts');
const actors = ['admin', 'concierge', 'admin', 'it', 'monitor'].map((role, index) => ({
  id: randomUUID(),
  role,
  name: index === 2 ? 'MARKETING' : role,
  must_change: 0,
}));
for (const actor of actors)
  await run(
    'INSERT INTO users VALUES(?,?,?,?,?,?,1,0)',
    actor.id,
    actor.id + '@order.test',
    hashPassword('q'),
    actor.role,
    null,
    actor.name,
  );
let code = 88000000;
async function fixture() {
  const department = randomUUID();
  await run('INSERT INTO departments VALUES(?,?,1)', department, 'Order Test ' + code);
  for (const name of ['Aria', 'Ben', 'Cara'])
    await mutate(actors[0], 'employee.save', {
      code: String(++code),
      email: `${code}@staff-order.test`,
      first_name: name,
      last_name: 'Member',
      department_id: department,
      position: 'Staff',
      hired_on: '2026-01-01',
    });
  const data = await snapshot(actors[0], '2026-11-30');
  const ids = sortRosterEmployees(
    data,
    department,
    data.employees.filter((e: any) => e.department_id === department),
  ).map((e) => e.id);
  return { department, ids };
}

test('Admin, Concierge and Marketing save department order, shared by monitoring and print/PDF selection', async () => {
  for (const actor of actors.slice(0, 3)) {
    const { department, ids } = await fixture();
    const next = [...ids].reverse();
    await mutate(actor, 'roster.reorder', {
      department_id: department,
      employee_ids: next,
      previous_order: [],
    });
    for (const viewer of actors) {
      const data = await snapshot(viewer, '2026-11-30');
      assert.deepEqual(data.roster_order[department], next);
      assert.deepEqual(
        printScheduleData(data, department, '2026-11-30').employees.map((e) => e.id),
        next,
      );
      const html = renderPrintSchedule(data, department, '2026-11-30');
      assert(html.indexOf('Cara Member') < html.indexOf('Ben Member'));
      assert(html.indexOf('Ben Member') < html.indexOf('Aria Member'));
    }
    const event = await one(
      "SELECT user_id FROM audit_logs WHERE target_id=? AND action='roster.order.updated'",
      department,
    );
    assert.equal(event.user_id, actor.id);
  }
});

test('IT, monitoring and employee accounts cannot reorder employees', async () => {
  const { department, ids } = await fixture();
  for (const actor of [...actors.slice(3), { role: 'employee', id: randomUUID() }])
    await assert.rejects(
      mutate(actor, 'roster.reorder', {
        department_id: department,
        employee_ids: [...ids].reverse(),
        previous_order: [],
      }),
      (error: any) => error.status === 403,
    );
  assert.equal(
    await one('SELECT value FROM system_settings WHERE key=?', 'roster_order.' + department),
    undefined,
  );
});

test('invalid or foreign employee IDs are rejected without changing the saved order', async () => {
  const { department, ids } = await fixture();
  const foreign = await fixture();
  for (const invalid of [[], 'bad', [ids[0], ids[0]], [randomUUID()], [foreign.ids[0]], [42]])
    await assert.rejects(
      mutate(actors[0], 'roster.reorder', {
        department_id: department,
        employee_ids: invalid,
        previous_order: [],
      }),
      (error: any) => error.status === 400,
    );
  assert.equal(
    await one('SELECT value FROM system_settings WHERE key=?', 'roster_order.' + department),
    undefined,
  );
});

test('partial row ordering keeps hidden employees in place and new employees remain in the roster', async () => {
  const { department, ids } = await fixture();
  await mutate(actors[0], 'roster.reorder', {
    department_id: department,
    employee_ids: [ids[2], ids[0]],
    previous_order: [],
  });
  assert.deepEqual(
    JSON.parse(
      (await one('SELECT value FROM system_settings WHERE key=?', 'roster_order.' + department))
        .value,
    ),
    [ids[2], ids[1], ids[0]],
  );
  await mutate(actors[0], 'employee.save', {
    code: String(++code),
    email: `${code}@staff-order.test`,
    first_name: 'Dalia',
    last_name: 'Member',
    department_id: department,
    position: 'Staff',
    hired_on: '2026-01-01',
  });
  const selected = printScheduleData(
    await snapshot(actors[0], '2026-11-30'),
    department,
    '2026-11-30',
  ).employees;
  assert.deepEqual(
    selected.slice(0, 3).map((e) => e.id),
    [ids[2], ids[1], ids[0]],
  );
  assert.equal(selected[3].first_name, 'Dalia');
});

test('concurrent/stale saves cannot silently overwrite another user’s row order', async () => {
  const { department, ids } = await fixture();
  const results = await Promise.allSettled([
    mutate(actors[0], 'roster.reorder', {
      department_id: department,
      employee_ids: [ids[1], ids[0], ids[2]],
      previous_order: [],
    }),
    mutate(actors[1], 'roster.reorder', {
      department_id: department,
      employee_ids: [...ids].reverse(),
      previous_order: [],
    }),
  ]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected') as PromiseRejectedResult;
  assert.equal(failed.reason.status, 409);
});

test('drag/keyboard moves and stored order parsing are stable without mutating caller arrays', () => {
  const ids = ['a', 'b', 'c'];
  assert.deepEqual(moveRosterEmployee(ids, 'c', 'a'), ['c', 'a', 'b']);
  assert.deepEqual(moveRosterEmployee(ids, 'a', 'c'), ['b', 'c', 'a']);
  assert.deepEqual(moveRosterEmployee(ids, 'missing', 'a'), ids);
  assert.deepEqual(ids, ['a', 'b', 'c']);
  assert.deepEqual(mergeRosterOrder(ids, ['c', 'a']), ['c', 'b', 'a']);
  assert.deepEqual(parseRosterOrder('broken JSON'), []);
  assert.deepEqual(parseRosterOrder('["a","a","b"]'), ['a', 'b']);
});
