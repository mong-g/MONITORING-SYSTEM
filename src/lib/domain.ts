export type Role = 'admin' | 'employee' | 'concierge';
export type Row = Record<string, any>;
export const TIMEZONE = 'Asia/Manila';
export function today(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}
export function addDays(date: string, days: number) {
  const d = new Date(date + 'T12:00:00+08:00');
  d.setUTCDate(d.getUTCDate() + days);
  return today(d);
}
export function shiftBounds(date: string, start: string, end: string) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) ||
    !Number.isFinite(Date.parse(date + 'T00:00:00Z')) ||
    new Date(date + 'T00:00:00Z').toISOString().slice(0, 10) !== date
  )
    throw new Error('Enter a valid work date and shift times.');
  return {
    starts_at: new Date(`${date}T${start}:00+08:00`).toISOString(),
    ends_at: new Date(`${end <= start ? addDays(date, 1) : date}T${end}:00+08:00`).toISOString(),
  };
}
export function overlaps(a: string, b: string, c: string, d: string) {
  return a < d && b > c;
}
export function isPresentOnWorkDate(row: Row, workDate: string) {
  // Overnight attendance belongs to the date on which the displayed shift starts.
  return row.status === 'Present' && row.schedule?.work_date === workDate;
}
export function attendanceState(
  schedule: Row | undefined,
  record: Row | undefined,
  leave: boolean,
  now = new Date(),
  grace = 5,
) {
  const approved = schedule?.state === 'published';
  const started = !!schedule && now.getTime() >= Date.parse(schedule.starts_at);
  const ended = !!schedule && now.getTime() >= Date.parse(schedule.ends_at);
  let status = 'No Schedule';
  if (leave) status = 'On Leave';
  else if (schedule?.type === 'day_off') status = 'Day Off';
  else if (record?.confirmation === 'absent') status = 'Absent';
  else if (record?.time_in || record?.confirmation === 'present') status = 'Present';
  else if (approved && started) status = 'Present';
  else if (schedule)
    status = now.getTime() < Date.parse(schedule.starts_at) ? 'Upcoming Shift' : 'Unconfirmed';
  const conflict = !!(leave && (record?.time_in || record?.confirmation === 'present'));
  let availability = 'Availability Unknown';
  if (conflict) availability = 'Review Required';
  else if (leave) availability = 'On Leave';
  else if (schedule?.type === 'day_off') availability = 'Day Off';
  else if (record?.time_out) availability = 'Off Duty';
  else if (record?.confirmation === 'absent') availability = 'Unavailable';
  else if (schedule && now.getTime() < Date.parse(schedule.starts_at))
    availability = 'Not Yet On Duty';
  else if (ended)
    availability = record?.time_in
      ? 'Shift Ended · Unconfirmed'
      : approved
        ? 'Off Duty'
        : 'Attendance Unconfirmed';
  else if (schedule && (record?.time_in || approved)) availability = 'Currently On Duty';
  else if (schedule) availability = 'Attendance Unconfirmed';
  let punctuality = '';
  if (record?.time_in && schedule)
    punctuality =
      Date.parse(record.time_in) > Date.parse(schedule.starts_at) + grace * 60000
        ? 'Late'
        : 'On Time';
  if (record?.time_out && schedule && Date.parse(record.time_out) < Date.parse(schedule.ends_at))
    punctuality = punctuality ? `${punctuality} · Early Departure` : 'Early Departure';
  return {
    status,
    availability,
    punctuality,
    conflict,
    presence_source:
      status === 'Present' && !record?.time_in && record?.confirmation !== 'present'
        ? 'schedule'
        : null,
    completed: !!record?.time_out || !!(schedule && now.getTime() >= Date.parse(schedule.ends_at)),
  };
}
