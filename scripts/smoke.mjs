import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
const base = process.env.SMOKE_URL;
const credentialsFile = process.env.SMOKE_CREDENTIALS_FILE;
if (
  !base ||
  new URL(base).hostname !== '127.0.0.1' ||
  !credentialsFile ||
  process.env.RUNTIME_TEST_FIXTURE !== '1' ||
  process.env.DATABASE_URL ||
  !resolve(credentialsFile).startsWith(resolve('.local/runtime-')) ||
  dirname(resolve(credentialsFile)) !== dirname(resolve(process.env.DATABASE_PATH || ''))
)
  throw new Error(
    'Use npm run test:runtime to create an isolated test instance. Live hosts are not allowed.',
  );
const credentials = JSON.parse(readFileSync(credentialsFile, 'utf8'));
const request = (path, options = {}) =>
  fetch(base + path, { ...options, signal: AbortSignal.timeout(20000), redirect: 'manual' });
const post = (path, data, cookie, origin = base) =>
  request(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: origin,
      ...(cookie ? { Cookie: cookie } : {}),
    },
    body: JSON.stringify(data),
  });
async function signIn(role, email) {
  const entry = credentials.find((c) => c.role === role && (!email || c.email === email));
  assert(entry, `Fixture account missing for ${role}.`);
  const response = await post('/api/auth/login', { email: entry.email, password: entry.password });
  assert.equal(response.status, 200, `Test ${role} login failed.`);
  assert.match(response.headers.get('set-cookie'), /HttpOnly/i);
  assert.match(response.headers.get('set-cookie'), /SameSite=strict/i);
  return response.headers.get('set-cookie').split(';')[0];
}
const loginPage = await request('/login');
assert.equal(loginPage.status, 200);
const policy = loginPage.headers.get('content-security-policy') || '';
const scripts = policy.split(';').find((p) => p.trim().startsWith('script-src')) || '';
assert.match(scripts, /'nonce-[A-Za-z0-9+/=]+'/);
assert.match(scripts, /'strict-dynamic'/);
assert(!scripts.includes('unsafe-inline') && !scripts.includes('unsafe-eval'));
const nonce = scripts.match(/'nonce-([^']+)'/)[1];
const html = await loginPage.text();
assert(html.includes(`nonce="${nonce}"`));
assert(html.includes('Developed by Elijah Ortega'));
assert.match(loginPage.headers.get('cache-control') || '', /no-store/);
assert.equal(loginPage.headers.get('x-frame-options'), 'DENY');
assert.equal(loginPage.headers.get('x-content-type-options'), 'nosniff');
assert.equal(loginPage.headers.get('x-powered-by'), null);
assert.notEqual(policy, (await request('/login')).headers.get('content-security-policy'));
assert.equal((await request('/api/data')).status, 401);
assert.equal((await request('/print/schedule?department=missing&date=2026-11-30')).status, 303);
assert.equal(
  (await post('/api/auth/login', { email: 'x', password: 'x' }, null, 'https://other.example'))
    .status,
  403,
);
const admin = await signIn('admin'),
  concierge = await signIn('concierge'),
  monitor = await signIn('monitor'),
  marketing = await signIn('admin', 'marketing@onyx');
let it = await signIn('it');
const itSetup = await post(
  '/api/auth/password',
  {
    current_password: credentials.find((c) => c.role === 'it').password,
    password: 'Isolated runtime IT setup',
  },
  it,
);
assert.equal(itSetup.status, 200);
it = itSetup.headers.get('set-cookie').split(';')[0];
assert.equal(
  (await post('/api/auth/login', { email: 'employee@runtime.test', password: 'not-a-login' }))
    .status,
  401,
);
const data = async (cookie) => {
  const response = await request('/api/data', { headers: { Cookie: cookie } });
  assert.equal(response.status, 200);
  return response.json();
};
const adminData = await data(admin),
  conciergeData = await data(concierge),
  monitorData = await data(monitor),
  itData = await data(it);
for (const cookie of [admin, concierge, marketing, monitor, it]) {
  const avatar = { kind: 'icon', icon: 'star', color: 'blue' };
  const response = await post(
    '/api/action',
    { action: 'account.avatar.save', data: { avatar } },
    cookie,
  );
  assert.equal(response.status, 200);
  assert.deepEqual((await data(cookie)).user.avatar, avatar);
}
const sharp = (await import('sharp')).default;
const avatarPhoto =
  'data:image/jpeg;base64,' +
  (
    await sharp({ create: { width: 96, height: 96, channels: 3, background: '#dbc482' } })
      .jpeg()
      .toBuffer()
  ).toString('base64');
assert.equal(
  (
    await post(
      '/api/action',
      { action: 'account.avatar.save', data: { avatar: { kind: 'photo', photo: avatarPhoto } } },
      monitor,
    )
  ).status,
  200,
);
assert.equal((await data(monitor)).user.avatar.kind, 'photo');
assert.equal((await data(admin)).user.avatar.kind, 'icon');
assert.equal(
  (
    await post(
      '/api/action',
      {
        action: 'account.avatar.save',
        data: { id: adminData.user.id, avatar: { kind: 'initials', color: 'gold' } },
      },
      monitor,
    )
  ).status,
  400,
);
assert.equal(
  (
    await post(
      '/api/action',
      {
        action: 'account.avatar.save',
        data: { avatar: { kind: 'photo', photo: 'data:image/jpeg;base64,YmFk' } },
      },
      monitor,
    )
  ).status,
  400,
);
assert(Array.isArray(adminData.employees) && Array.isArray(conciergeData.employees));
assert(
  !monitorData.employees && !monitorData.accounts && !monitorData.audit && !monitorData.leaves,
);
assert(monitorData.rows.every((row) => !('email' in row) && !('contact' in row)));
assert(Array.isArray(itData.accounts) && itData.accounts.every((a) => !('password_hash' in a)));
assert(itData.accounts.every((a) => a.role !== 'employee'));
const staffCreated = await post(
  '/api/action',
  {
    action: 'employee.save',
    data: {
      code: '87654321',
      first_name: 'Staff',
      last_name: 'Only',
      email: 'staff.only@runtime.test',
      department_id: adminData.departments.find((d) => d.name === 'IT').id,
      position: 'Staff',
      hired_on: '2026-11-30',
    },
  },
  admin,
);
assert.equal(staffCreated.status, 200);
assert.equal((await staffCreated.json()).temporary_password, undefined);
assert.equal((await data(it)).accounts.length, itData.accounts.length);
const orderDepartment = adminData.departments.find((d) => d.name === 'IT').id;
for (const actor of [admin, concierge, marketing]) {
  const current = await data(actor);
  const previous = current.roster_order?.[orderDepartment] || [];
  const ids = previous.length
    ? previous
    : current.employees.filter((e) => e.department_id === orderDepartment).map((e) => e.id);
  const reordered = [...ids].reverse();
  const saved = await post(
    '/api/action',
    {
      action: 'roster.reorder',
      data: { department_id: orderDepartment, employee_ids: reordered, previous_order: previous },
    },
    actor,
  );
  assert.equal(saved.status, 200);
  assert.deepEqual((await data(monitor)).roster_order[orderDepartment], reordered);
}
for (const actor of [it, monitor])
  assert.equal(
    (
      await post(
        '/api/action',
        {
          action: 'roster.reorder',
          data: { department_id: orderDepartment, employee_ids: [], previous_order: [] },
        },
        actor,
      )
    ).status,
    403,
  );
const printQuery = new URLSearchParams({
  department: adminData.departments.find((d) => d.name === 'IT').id,
  date: adminData.selected,
});
for (const cookie of [admin, concierge, marketing, monitor]) {
  const printed = await request('/print/schedule?' + printQuery, { headers: { Cookie: cookie } });
  assert.equal(printed.status, 200);
  assert.match(printed.headers.get('content-type'), /text\/html/);
  assert.match(printed.headers.get('cache-control'), /no-store/);
  const html = await printed.text();
  assert(html.includes('>Print</button>'));
  assert(html.includes('format=pdf">Save PDF</a>'));
  assert(!html.includes('>Draft<'));
  assert(!html.includes('_next/'));
  assert(!html.includes('setInterval'));
  assert(!html.includes('employee@runtime.test'));
  assert(html.indexOf('Staff Only') < html.indexOf('Runtime Employee'));
  const nonce = printed.headers.get('content-security-policy').match(/'nonce-([^']+)'/)[1];
  assert(html.includes('nonce="' + nonce + '"'));
  const pdfResponse = await request('/print/schedule?' + printQuery + '&format=pdf', {
    headers: { Cookie: cookie },
  });
  assert.equal(pdfResponse.status, 200);
  assert.equal(pdfResponse.headers.get('content-type'), 'application/pdf');
  assert.equal(
    pdfResponse.headers.get('content-disposition'),
    'attachment; filename="it-schedule.pdf"',
  );
  assert.match(pdfResponse.headers.get('cache-control'), /no-store/);
  assert.equal(
    Buffer.from(await pdfResponse.arrayBuffer())
      .subarray(0, 5)
      .toString(),
    '%PDF-',
  );
  const checked = await request('/print/schedule?' + printQuery + '&format=check', {
    headers: { Cookie: cookie },
  });
  assert.equal(checked.status, 200);
  assert.deepEqual(await checked.json(), { ok: true, issues: [] });
}
const coverageShift = adminData.schedules.find((s) => s.name === 'Runtime Coverage mid');
assert(coverageShift);
assert.equal(
  (await post('/api/action', { action: 'schedule.delete', data: { id: coverageShift.id } }, admin))
    .status,
  200,
);
for (const cookie of [admin, concierge, marketing, monitor]) {
  for (const format of ['', '&format=pdf']) {
    const blocked = await request('/print/schedule?' + printQuery + format, {
      headers: { Cookie: cookie },
    });
    assert.equal(blocked.status, 409);
    assert.match(blocked.headers.get('content-type'), /text\/html/);
    assert.equal(blocked.headers.get('content-disposition'), null);
    const html = await blocked.text();
    assert(html.includes('Cannot print or save this schedule'));
    assert(html.includes(coverageShift.work_date));
    assert(html.includes('Mid shift (1300H - 2200H)'));
    assert(!html.includes('id="print-schedule"'));
    assert(!html.includes('employee@runtime.test'));
  }
  const checked = await request('/print/schedule?' + printQuery + '&format=check&search=Nobody', {
    headers: { Cookie: cookie },
  });
  assert.equal(checked.status, 409);
  const result = await checked.json();
  assert.equal(result.ok, false);
  assert.equal(result.issues.length, 1);
  assert.equal(result.issues[0].date, coverageShift.work_date);
  assert.deepEqual(
    result.issues[0].missing.map((s) => s.key),
    ['mid'],
  );
}
assert.equal(
  (
    await post(
      '/api/action',
      {
        action: 'schedule.save',
        data: {
          id: coverageShift.id,
          employee_id: coverageShift.employee_id,
          work_date: coverageShift.work_date,
          name: coverageShift.name,
          start_time: '13:00',
          end_time: '22:00',
          state: 'published',
          type: 'work',
        },
      },
      concierge,
    )
  ).status,
  200,
);
assert.equal(
  (await request('/print/schedule?' + printQuery, { headers: { Cookie: admin } })).status,
  200,
);
assert.equal(
  (await request('/print/schedule?department=x&date=bad', { headers: { Cookie: admin } })).status,
  400,
);
assert.equal(
  (
    await request('/print/schedule?department=missing&date=2026-11-30', {
      headers: { Cookie: admin },
    })
  ).status,
  404,
);
const shift = adminData.schedules.find((s) => s.name === 'Runtime Test Shift');
assert(shift);
const absent = {
  action: 'attendance.adjust',
  data: {
    schedule_id: shift.id,
    confirmation: 'absent',
    reason: 'Isolated runtime absence check.',
  },
};
for (const cookie of [monitor, it])
  assert.equal((await post('/api/action', absent, cookie)).status, 403);
assert.equal((await post('/api/action', absent, admin)).status, 200);
assert.equal((await data(monitor)).rows.find((r) => r.id === shift.employee_id).status, 'Absent');
const clearAbsence = {
  ...absent,
  data: {
    ...absent.data,
    confirmation: 'automatic',
    reason: 'Mistaken absence corrected in isolated testing.',
  },
};
for (const cookie of [monitor, it])
  assert.equal((await post('/api/action', clearAbsence, cookie)).status, 403);
assert.equal((await post('/api/action', clearAbsence, concierge)).status, 200);
const reopened = (await data(admin)).schedules.find((s) => s.id === shift.id);
assert(!reopened.attendance_locked);
assert.equal(reopened.attendance_confirmation, null);
assert.equal(
  (
    await post(
      '/api/action',
      {
        action: 'schedule.save',
        data: {
          id: shift.id,
          employee_id: shift.employee_id,
          work_date: shift.work_date,
          name: shift.name,
          start_time: '00:00',
          end_time: '23:58',
          state: 'published',
          type: 'work',
        },
      },
      admin,
    )
  ).status,
  200,
);
assert.equal((await post('/api/action', absent, admin)).status, 200);
assert.equal(
  (
    await post(
      '/api/action',
      { ...absent, data: { ...absent.data, confirmation: 'present' } },
      concierge,
    )
  ).status,
  200,
);
assert.equal((await data(monitor)).rows.find((r) => r.id === shift.employee_id).status, 'Present');
assert.equal((await request('/api/storage', { headers: { Cookie: concierge } })).status, 200);
for (const cookie of [monitor, it])
  assert.equal((await request('/api/storage', { headers: { Cookie: cookie } })).status, 403);
const redirect = await request('/admin/dashboard', { headers: { Cookie: monitor } });
assert.equal(redirect.status, 307);
assert(redirect.headers.get('location').includes('/monitor/dashboard'));
assert.equal(
  (
    await request('/api/action', {
      method: 'POST',
      headers: { Origin: base, 'Content-Type': 'application/json', Cookie: admin },
      body: 'not json',
    })
  ).status,
  400,
);
assert.equal((await post('/api/action', { text: 'é'.repeat(11000) }, admin)).status, 413);
assert.equal((await request('/admin/missing-page', { headers: { Cookie: admin } })).status, 404);
assert((await request('/admin/dashboard', { headers: { Cookie: admin } })).ok);
await Promise.all(
  [admin, concierge, monitor, it].map((cookie) => post('/api/auth/logout', {}, cookie)),
);
assert.equal((await request('/api/data', { headers: { Cookie: admin } })).status, 401);
console.log(
  'Runtime checks passed: department roles including Marketing, saved employee row ordering, staff-only employee creation, blocked employee login, print/PDF coverage checks, security headers/CSP, CSRF/body limits, private data, attendance overrides, storage access, redirects, 404 and logout.',
);
