import { addDays, overlaps, shiftBounds, TIMEZONE, type Row } from './domain.ts';

export function parseRosterOrder(value: string | undefined): string[] {
  try {
    const ids = JSON.parse(value || '[]');
    return Array.isArray(ids) && ids.every((id) => typeof id === 'string')
      ? [...new Set<string>(ids)]
      : [];
  } catch {
    return [];
  }
}

export function sortRosterEmployees(data: Row, departmentId: string, employees: Row[]): Row[] {
  const rank = new Map<string, number>(
    (data.roster_order?.[departmentId] || []).map((id: string, index: number) => [id, index]),
  );
  return [...employees].sort(
    (a, b) =>
      (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER) ||
      `${a.first_name} ${a.last_name}`.localeCompare(`${b.first_name} ${b.last_name}`, 'en') ||
      String(a.id).localeCompare(String(b.id)),
  );
}

export function moveRosterEmployee(ids: string[], from: string, to: string): string[] {
  const source = ids.indexOf(from),
    target = ids.indexOf(to);
  if (source < 0 || target < 0 || source === target) return [...ids];
  const reordered = [...ids];
  reordered.splice(source, 1);
  reordered.splice(target, 0, from);
  return reordered;
}

// Reorder only the supplied rows, keeping hidden/inactive employees in their existing slots.
export function mergeRosterOrder(current: string[], reordered: string[]): string[] {
  const changed = new Set(reordered);
  let index = 0;
  return current.map((id) => (changed.has(id) ? reordered[index++] : id));
}

export type CompanyCutoff = { start: string; end: string; days: number; kind: '26-10' | '11-25' };

function adjacentMonth(month: string, offset: number) {
  const date = new Date(month + '-01T00:00:00.000Z');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return date.toISOString().slice(0, 7);
}

export function companyCutoff(date: string): CompanyCutoff {
  shiftBounds(date, '00:00', '00:00');
  const month = date.slice(0, 7),
    day = Number(date.slice(-2));
  const start = day <= 10 ? adjacentMonth(month, -1) + '-26' : month + (day <= 25 ? '-11' : '-26');
  const end =
    day <= 10 ? month + '-10' : day <= 25 ? month + '-25' : adjacentMonth(month, 1) + '-10';
  const days =
    Math.round((Date.parse(end + 'T00:00:00Z') - Date.parse(start + 'T00:00:00Z')) / 86400000) + 1;
  return { start, end, days, kind: day >= 11 && day <= 25 ? '11-25' : '26-10' };
}

export function adjacentCutoff(date: string, direction: -1 | 1) {
  const period = companyCutoff(date);
  return companyCutoff(addDays(direction === -1 ? period.start : period.end, direction));
}

export function cutoffLabel(period: CompanyCutoff) {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIMEZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  return `${format.format(new Date(period.start + 'T12:00:00+08:00'))} – ${format.format(new Date(period.end + 'T12:00:00+08:00'))}`;
}

export const ROSTER_PRESETS = [
  {
    name: 'Morning Shift',
    start: '06:00',
    end: '15:00',
    type: 'work',
    color: 'morning',
    label: '0600H – 1500H',
    break_minutes: 60,
  },
  {
    name: 'Afternoon Shift',
    start: '13:00',
    end: '22:00',
    type: 'work',
    color: 'afternoon',
    label: '1300H – 2200H',
    break_minutes: 60,
  },
  {
    name: 'Night Shift',
    start: '21:00',
    end: '06:00',
    type: 'work',
    color: 'night',
    label: '2100H – 0600H',
    break_minutes: 60,
  },
  {
    name: 'Office Shift',
    start: '08:00',
    end: '17:00',
    type: 'work',
    color: 'office',
    label: '0800H – 1700H',
    break_minutes: 60,
  },
  {
    name: 'Day Off',
    start: '00:00',
    end: '00:00',
    type: 'day_off',
    color: 'off',
    label: 'OFF',
    break_minutes: 0,
  },
] as const;

export function rosterTime(value: string) {
  return (
    new Intl.DateTimeFormat('en-GB', {
      timeZone: TIMEZONE,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .format(new Date(value))
      .replace(':', '') + 'H'
  );
}
export function rosterLabel(s: Row) {
  const label =
    s.type === 'day_off' ? 'OFF' : `${rosterTime(s.starts_at)} – ${rosterTime(s.ends_at)}`;
  return s.attendance_confirmation === 'absent' ? `ABSENT · ${label}` : label;
}
export function rosterColor(s: Row) {
  if (s.attendance_confirmation === 'absent') return 'absent';
  if (s.type === 'day_off') return 'off';
  if (rosterTime(s.starts_at) === '0800H' && rosterTime(s.ends_at) === '1700H') return 'office';
  const hour = Number(rosterTime(s.starts_at).slice(0, 2));
  return hour >= 20 || hour < 6 ? 'night' : hour >= 12 ? 'afternoon' : 'morning';
}
export function rosterDates(start: string, count: number) {
  if (!Number.isInteger(count) || count < 1 || count > 31)
    throw Error('Select a range from 1 to 31 days.');
  return Array.from({ length: count }, (_, i) => addDays(start, i));
}
export function rosterPeriod(dates: string[]) {
  const month = new Intl.DateTimeFormat('en-PH', { timeZone: TIMEZONE, month: 'long' });
  const labels = [
    ...new Set(
      dates.map((d) => `${month.format(new Date(d + 'T12:00:00+08:00'))} ${d.slice(0, 4)}`),
    ),
  ];
  return 'MONTH OF ' + labels.join(' & ').toUpperCase();
}
export function rosterLeaveConflict(s: Row, leaves: Row[]) {
  return leaves.some(
    (l) =>
      l.employee_id === s.employee_id &&
      l.status === 'approved' &&
      overlaps(
        s.starts_at,
        s.ends_at,
        new Date(l.starts_on + 'T00:00:00+08:00').toISOString(),
        new Date(addDays(l.ends_on, 1) + 'T00:00:00+08:00').toISOString(),
      ),
  );
}
