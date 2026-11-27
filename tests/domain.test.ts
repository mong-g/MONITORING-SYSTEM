import { test } from 'node:test';
import assert from 'node:assert/strict';
import { attendanceState, shiftBounds, today, overlaps } from '../src/lib/domain.ts';
const s = { starts_at: '2026-11-23T14:00:00.000Z', ends_at: '2026-11-23T22:00:00.000Z' },
  now = new Date('2026-11-23T18:00:00Z');
test('overnight shift uses next calendar day in Manila', () => {
  assert.deepEqual(shiftBounds('2026-11-23', '22:00', '06:00'), s);
  assert.equal(today(now), '2026-11-24');
});
test('scheduled employee is unconfirmed, not present or absent', () => {
  const r = attendanceState(s, undefined, false, now);
  assert.equal(r.status, 'Unconfirmed');
  assert.equal(r.availability, 'Attendance Unconfirmed');
});
test('time in establishes present and current duty within active shift', () => {
  const r = attendanceState(s, { time_in: s.starts_at }, false, now);
  assert.equal(r.status, 'Present');
  assert.equal(r.availability, 'Currently On Duty');
});
test('time out preserves present and ends current duty', () => {
  const r = attendanceState(
    s,
    { time_in: s.starts_at, time_out: '2026-11-23T17:00:00Z' },
    false,
    now,
  );
  assert.equal(r.status, 'Present');
  assert.equal(r.availability, 'Off Duty');
  assert.match(r.punctuality, /Early Departure/);
});
test('ended shift without time out has unconfirmed availability', () => {
  assert.equal(
    attendanceState(s, { time_in: s.starts_at }, false, new Date('2026-11-23T23:00:00Z'))
      .availability,
    'Shift Ended · Unconfirmed',
  );
});
test('future time in does not establish duty before shift begins', () => {
  assert.equal(
    attendanceState(s, { time_in: '2026-11-23T13:45:00Z' }, false, new Date('2026-11-23T13:50:00Z'))
      .availability,
    'Not Yet On Duty',
  );
});
test('verified presence without time in does not establish duty', () => {
  const r = attendanceState(s, { confirmation: 'present' }, false, now);
  assert.equal(r.status, 'Present');
  assert.notEqual(r.availability, 'Currently On Duty');
});
test('confirmed absence is distinct from unconfirmed', () => {
  assert.equal(attendanceState(s, { confirmation: 'absent' }, false, now).status, 'Absent');
});
test('leave attendance conflict is flagged', () => {
  const r = attendanceState(s, { time_in: s.starts_at }, true, now);
  assert.equal(r.status, 'On Leave');
  assert.equal(r.conflict, true);
  assert.equal(r.availability, 'Review Required');
});
test('late grace does not mark on time employee as late', () => {
  assert.equal(
    attendanceState(s, { time_in: '2026-11-23T14:05:00Z' }, false, now, 5).punctuality,
    'On Time',
  );
  assert.equal(
    attendanceState(s, { time_in: '2026-11-23T14:06:00Z' }, false, now, 5).punctuality,
    'Late',
  );
});
test('adjacent shifts do not overlap', () => assert.equal(overlaps('01', '02', '02', '03'), false));
test('invalid schedule dates and times are rejected', () => {
  assert.throws(() => shiftBounds('2026-02-30', '22:00', '06:00'));
  assert.throws(() => shiftBounds('2026-11-23', '25:00', '06:00'));
});
