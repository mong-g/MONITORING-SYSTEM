import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  ROSTER_PRESETS,
  companyCutoff,
  adjacentCutoff,
  cutoffLabel,
  rosterColor,
  rosterDates,
  rosterLabel,
  rosterLeaveConflict,
  rosterPeriod,
} from '../src/lib/roster.ts';
import { shiftBounds } from '../src/lib/domain.ts';

test('confirmed absences are visible on the roster while retaining the original duty times', () => {
  const shift = {
    ...shiftBounds('2026-11-28', '08:00', '17:00'),
    type: 'work',
    attendance_confirmation: 'absent',
  };
  assert.equal(rosterLabel(shift), 'ABSENT · 0800H – 1700H');
  assert.equal(rosterColor(shift), 'absent');
});

test('company cutoffs include their exact 10th, 11th, 25th, and 26th boundaries', () => {
  for (const [date, start, end, kind] of [
    ['2026-11-01', '2026-10-26', '2026-11-10', '26-10'],
    ['2026-11-10', '2026-10-26', '2026-11-10', '26-10'],
    ['2026-11-11', '2026-11-11', '2026-11-25', '11-25'],
    ['2026-11-24', '2026-11-11', '2026-11-25', '11-25'],
    ['2026-11-25', '2026-11-11', '2026-11-25', '11-25'],
    ['2026-11-26', '2026-11-26', '2026-12-10', '26-10'],
  ]) {
    const cutoff = companyCutoff(date);
    assert.equal(cutoff.start, start);
    assert.equal(cutoff.end, end);
    assert.equal(cutoff.kind, kind);
  }
});
test('26th–10th cutoff length follows month length and leap years', () => {
  for (const [start, end, days] of [
    ['2026-01-26', '2026-02-10', 16],
    ['2026-02-26', '2026-03-10', 13],
    ['2028-02-26', '2028-03-10', 14],
    ['2026-04-26', '2026-05-10', 15],
  ] as const) {
    const cutoff = companyCutoff(start);
    assert.equal(cutoff.end, end);
    assert.equal(cutoff.days, days);
    assert.equal(rosterDates(cutoff.start, cutoff.days).at(-1), end);
  }
});
test('cutoff navigation alternates periods across December and January', () => {
  const december = companyCutoff('2026-12-31');
  assert.equal(december.start, '2026-12-26');
  assert.equal(december.end, '2027-01-10');
  assert.equal(adjacentCutoff(december.start, 1).start, '2027-01-11');
  assert.equal(adjacentCutoff('2027-01-11', -1).start, '2026-12-26');
  assert.equal(adjacentCutoff('2026-12-26', -1).start, '2026-12-11');
  assert.equal(adjacentCutoff('2027-01-11', 1).start, '2027-01-26');
});
test('every 11th–25th period is exactly fifteen inclusive dates', () => {
  for (const year of [2026, 2028])
    for (let month = 1; month <= 12; month++) {
      const date = `${year}-${String(month).padStart(2, '0')}-20`,
        cutoff = companyCutoff(date);
      assert.equal(cutoff.days, 15);
      assert.equal(cutoff.start.slice(-2), '11');
      assert.equal(cutoff.end.slice(-2), '25');
      assert.equal(adjacentCutoff(cutoff.start, 1).start.slice(-2), '26');
    }
});
test('cutoff labels include both dates and invalid dates are rejected', () => {
  assert.equal(cutoffLabel(companyCutoff('2026-11-26')), '26 Nov 2026 – 10 Dec 2026');
  assert.throws(() => companyCutoff('2026-02-30'));
});
test('roster date headings match a cross-month scheduling period', () => {
  const dates = rosterDates('2026-11-26', 15);
  assert.equal(dates[0], '2026-11-26');
  assert.equal(dates.at(-1), '2026-12-10');
  assert.equal(rosterPeriod(dates), 'MONTH OF NOVEMBER 2026 & DECEMBER 2026');
  assert.throws(() => rosterDates('2026-11-26', 32));
  assert.throws(() => rosterDates('2026-11-26', 0));
});
test('roster shift presets display the supplied format, including overnight duty', () => {
  for (const p of ROSTER_PRESETS) {
    const s = { ...shiftBounds('2026-11-26', p.start, p.end), type: p.type };
    assert.equal(rosterLabel(s), p.label);
    assert.equal(rosterColor(s), p.color);
    if (p.color === 'night')
      assert.equal(s.ends_at, shiftBounds('2026-11-26', '22:00', '07:00').ends_at);
  }
});
test('office quick shift is 08:00–17:00 with an editable one-hour break', () => {
  const office = ROSTER_PRESETS.find((p) => p.color === 'office');
  assert(office);
  assert.equal(office.start, '08:00');
  assert.equal(office.end, '17:00');
  assert.equal(office.break_minutes, 60);
  assert.equal(
    rosterLabel({ ...shiftBounds('2026-11-25', office.start, office.end), type: 'work' }),
    '0800H – 1700H',
  );
});
test('roster flags approved leave overlapping the next morning of a night shift', () => {
  const s = { ...shiftBounds('2026-11-26', '22:00', '07:00'), employee_id: 'employee' };
  const leave = {
    employee_id: 'employee',
    status: 'approved',
    starts_on: '2026-11-27',
    ends_on: '2026-11-27',
  };
  assert(rosterLeaveConflict(s, [leave]));
  assert(!rosterLeaveConflict(s, [{ ...leave, status: 'pending' }]));
});
