// Initial configuration only. Administrators manage these records in the database.
export const DEFAULT_DEPARTMENTS = [
  'IT',
  'CONCIERGE',
  'ADMIN',
  'BAR',
  'HOUSEKEEPING',
  'MAINTENANCE',
  'SLOT MACHINE TECHNICIAN',
  'CANTEEN',
  'TREASURY',
] as const;

export const DEFAULT_LEAVE_TYPES = [
  'Vacation Leave',
  'Sick Leave',
  'Emergency Leave',
  'Personal Leave',
  'Bereavement Leave',
  'Maternity Leave',
  'Paternity Leave',
  'Other Leave',
] as const;

export const DEFAULT_SHIFTS = [
  ['Morning Shift', '06:00', '14:00'],
  ['Afternoon Shift', '14:00', '22:00'],
  ['Night Shift', '22:00', '06:00'],
  ['Office Shift', '08:00', '17:00'],
] as const;
