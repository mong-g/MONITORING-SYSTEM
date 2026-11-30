import { shiftBounds, type Row } from './domain.ts';
import { companyCutoff, rosterDates, rosterLeaveConflict } from './roster.ts';

export const REQUIRED_SHIFTS = [
  { key: 'morning', label: 'Morning shift', start: '06:00', end: '15:00' },
  { key: 'mid', label: 'Mid shift', start: '13:00', end: '22:00' },
  { key: 'night', label: 'Night shift', start: '21:00', end: '06:00' },
] as const;

export type CoverageIssue = { date: string; missing: (typeof REQUIRED_SHIFTS)[number][] };

/** Check the whole department, independent of the employee search used for printing. */
export function scheduleCoverageIssues(
  data: Row,
  departmentId: string,
  date: string,
): CoverageIssue[] {
  const period = companyCutoff(date);
  const employees = new Map<string, Row>(
    (data.employees || data.rows || [])
      .filter((e: Row) => e.department_id === departmentId)
      .map((e: Row) => [e.id, e]),
  );
  const leaves = data.roster_leaves || data.leaves || [];
  const assignments = new Map<string, Row[]>();
  for (const schedule of data.schedules || []) {
    const employee = employees.get(schedule.employee_id);
    if (
      !employee ||
      (!employee.active && (!data.today || schedule.work_date >= data.today)) ||
      schedule.state !== 'published' ||
      schedule.type === 'day_off' ||
      schedule.attendance_confirmation === 'absent' ||
      schedule.work_date < period.start ||
      schedule.work_date > period.end ||
      rosterLeaveConflict(schedule, leaves)
    )
      continue;
    const shifts = assignments.get(schedule.work_date) || [];
    shifts.push(schedule);
    assignments.set(schedule.work_date, shifts);
  }
  return rosterDates(period.start, period.days).flatMap((day) => {
    const shifts = assignments.get(day) || [];
    const missing = REQUIRED_SHIFTS.filter((required) => {
      const bounds = shiftBounds(day, required.start, required.end);
      return !shifts.some((s) => s.starts_at === bounds.starts_at && s.ends_at === bounds.ends_at);
    });
    return missing.length ? [{ date: day, missing }] : [];
  });
}
