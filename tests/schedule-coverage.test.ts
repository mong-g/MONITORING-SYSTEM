import { test } from 'node:test';
import assert from 'node:assert/strict';
import { shiftBounds, type Row } from '../src/lib/domain.ts';
import { companyCutoff, rosterDates } from '../src/lib/roster.ts';
import { REQUIRED_SHIFTS, scheduleCoverageIssues } from '../src/lib/schedule-coverage.ts';
import { renderScheduleCoverageError } from '../src/lib/print-schedule.ts';

function fixture(date = '2026-11-30'): Row {
  const period = companyCutoff(date);
  return {
    today: '2026-11-30',
    user: { role: 'admin' },
    employees: REQUIRED_SHIFTS.map((s) => ({ id: s.key, department_id: 'admin', active: 1 })),
    schedules: rosterDates(period.start, period.days).flatMap((day) =>
      REQUIRED_SHIFTS.map((s) => ({
        id: `${day}-${s.key}`,
        employee_id: s.key,
        work_date: day,
        ...shiftBounds(day, s.start, s.end),
        type: 'work',
        state: 'published',
      })),
    ),
    leaves: [],
    departments: [{ id: 'admin', name: 'ADMIN' }],
  };
}

test('every date of both cutoffs requires morning, mid and overnight night assignments', () => {
  for (const date of ['2026-11-30', '2026-12-12', '2027-02-28']) {
    const data = fixture(date);
    const before = JSON.stringify(data);
    assert.deepEqual(scheduleCoverageIssues(data, 'admin', date), []);
    assert.equal(JSON.stringify(data), before);
  }
  const data = fixture();
  data.schedules = data.schedules.filter(
    (s: Row) => !['2026-11-26-morning', '2026-12-01-mid', '2026-12-10-night'].includes(s.id),
  );
  assert.deepEqual(
    scheduleCoverageIssues(data, 'admin', '2026-11-30').map((i) => [
      i.date,
      i.missing.map((s) => s.key),
    ]),
    [
      ['2026-11-26', ['morning']],
      ['2026-12-01', ['mid']],
      ['2026-12-10', ['night']],
    ],
  );
});

test('OFF, cancelled, unpublished, absent and approved leave do not provide coverage', () => {
  for (const replacement of [
    { type: 'day_off' },
    { state: 'cancelled' },
    { state: 'draft' },
    { attendance_confirmation: 'absent' },
  ]) {
    const data = fixture();
    Object.assign(
      data.schedules.find((s: Row) => s.id === '2026-12-01-mid'),
      replacement,
    );
    assert.deepEqual(
      scheduleCoverageIssues(data, 'admin', '2026-11-30').map((i) => i.missing.map((s) => s.key)),
      [['mid']],
    );
  }
  const data = fixture();
  data.leaves = [
    { employee_id: 'night', starts_on: '2026-12-02', ends_on: '2026-12-02', status: 'approved' },
  ];
  assert.deepEqual(
    scheduleCoverageIssues(data, 'admin', '2026-11-30').map((i) => i.date),
    ['2026-12-01', '2026-12-02'],
  );
  data.leaves[0].status = 'pending';
  assert.deepEqual(scheduleCoverageIssues(data, 'admin', '2026-11-30'), []);
});

test('office/custom hours are allowed but never substitute for a missing standard shift', () => {
  const data = fixture();
  const morning = data.schedules.find((s: Row) => s.id === '2026-12-01-morning');
  for (const times of [
    ['08:00', '17:00'],
    ['05:00', '16:00'],
    ['06:00', '14:59'],
  ]) {
    Object.assign(morning, shiftBounds('2026-12-01', times[0], times[1]));
    const issues = scheduleCoverageIssues(data, 'admin', '2026-11-30');
    assert.equal(issues.length, 1);
    assert.deepEqual(
      issues[0].missing.map((s) => s.key),
      ['morning'],
    );
  }
  Object.assign(morning, shiftBounds('2026-12-01', '06:00', '15:00'));
  data.schedules.push({ ...morning, id: 'extra', ...shiftBounds('2026-12-01', '08:00', '17:00') });
  assert.deepEqual(scheduleCoverageIssues(data, 'admin', '2026-11-30'), []);
});

test('other departments and inactive future assignments cannot hide missing shifts; history remains usable', () => {
  const data = fixture();
  data.employees[0].department_id = 'bar';
  assert(
    scheduleCoverageIssues(data, 'admin', '2026-11-30').every(
      (i) => i.missing.length === 1 && i.missing[0].key === 'morning',
    ),
  );
  data.employees[0].department_id = 'admin';
  data.employees[0].active = 0;
  const issues = scheduleCoverageIssues(data, 'admin', '2026-11-30');
  assert.equal(issues[0].date, '2026-11-30');
  assert(issues.every((i) => i.missing[0].key === 'morning'));
  data.employees[0].active = 1;
  data.rows = data.employees;
  delete data.employees;
  assert.deepEqual(scheduleCoverageIssues(data, 'admin', '2026-11-30'), []);
});

test('coverage error names each date and missing shift without export controls or unsafe HTML', () => {
  const html = renderScheduleCoverageError('<img src=x>', 'admin', [
    { date: '2026-12-01', missing: [REQUIRED_SHIFTS[0], REQUIRED_SHIFTS[2]] },
  ]);
  assert(html.includes('Cannot print or save this schedule'));
  assert(html.includes('2026-12-01'));
  assert(html.includes('Morning shift (0600H - 1500H)'));
  assert(html.includes('Night shift (2100H - 0600H, next day)'));
  assert(html.includes('&lt;img src=x&gt;'));
  assert(!html.includes('<img'));
  assert(!html.includes('window.print'));
  assert(!html.includes('format=pdf'));
  assert(html.includes('/admin/schedules'));
});
