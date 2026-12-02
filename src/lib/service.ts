import { randomUUID } from 'node:crypto';
import {
  all,
  one,
  run,
  transaction,
  hashPassword,
  tokenHash,
  verifyPassword,
  isPostgres,
} from './db.ts';
import { mergeRosterOrder, parseRosterOrder, sortRosterEmployees } from './roster.ts';
import { today, addDays, shiftBounds, attendanceState, overlaps, type Row } from './domain.ts';
import { formatPhilippineMobile, inputError, type InputRule } from './validation.ts';
import { pruneForNewSchedule } from './retention.ts';
import { readAccountAvatar, validAccountAvatar } from './account-avatar.ts';
import { normalizeAvatarPhoto } from './avatar-image.ts';
export class AppError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}
function assert(value: unknown, message: string, status = 400): asserts value {
  if (!value) throw new AppError(message, status);
}
function text(value: unknown, field: string, max = 200, required = true) {
  assert(
    typeof value === 'string' && value.length <= max && (!required || value.trim().length > 0),
    `Enter a valid ${field}.`,
  );
  return value.trim();
}
function date(value: unknown) {
  const d = text(value, 'date', 10);
  assert(
    /^\d{4}-\d{2}-\d{2}$/.test(d) &&
      Number.isFinite(Date.parse(d)) &&
      new Date(d).toISOString().slice(0, 10) === d,
    'Enter a valid date.',
  );
  return d;
}
function typedText(value: unknown, field: string, rule: InputRule, max: number, required = true) {
  const result = text(value, field, max, required);
  const error = inputError(rule, rule === 'employee-id' ? value : result, field, required);
  assert(!error, error);
  return result.normalize('NFC');
}
function integer(value: unknown, field: string) {
  const error = inputError('integer', value, field);
  assert(!error, error);
  return Number(value);
}
export function requireRole(user: Row, ...roles: string[]) {
  assert(roles.includes(user.role), 'You do not have permission to perform this action.', 403);
}
async function audit(
  user: Row,
  action: string,
  id: string,
  before: unknown,
  after: unknown,
  reason = '',
) {
  await run(
    'INSERT INTO audit_logs VALUES(?,?,?,?,?,?,?,?)',
    randomUUID(),
    user.id,
    action,
    id,
    before ? JSON.stringify(before) : null,
    after ? JSON.stringify(after) : null,
    reason,
    new Date().toISOString(),
  );
}
function effectiveSchedule(s: Row, a?: Row) {
  return a ? { ...s, starts_at: a.scheduled_start, ends_at: a.scheduled_end } : s;
}
async function approvedLeave(employeeId: string, schedule: Row | undefined, workDate: string) {
  const start = schedule?.starts_at || `${workDate}T00:00:00+08:00`;
  const end = schedule?.ends_at || `${addDays(workDate, 1)}T00:00:00+08:00`;
  return (
    await all("SELECT * FROM leave_requests WHERE employee_id=? AND status='approved'", employeeId)
  ).some((l) =>
    overlaps(
      new Date(start).toISOString(),
      new Date(end).toISOString(),
      new Date(l.starts_on + 'T00:00:00+08:00').toISOString(),
      new Date(addDays(l.ends_on, 1) + 'T00:00:00+08:00').toISOString(),
    ),
  );
}
export async function snapshot(user: Row, selected = today(), now = new Date()) {
  date(selected);
  const employees = await all(
    `SELECT e.id,e.code,e.first_name,e.last_name,e.department_id,e.position,e.active,d.name department FROM employees e JOIN departments d ON d.id=e.department_id ${user.role === 'employee' ? 'WHERE e.id=?' : 'WHERE e.active=1'} ORDER BY e.first_name,e.last_name`,
    ...(user.role === 'employee' ? [user.employee_id] : []),
  );
  const settings = Object.fromEntries(
    (
      await all(
        "SELECT key,value FROM system_settings WHERE key NOT LIKE 'account_avatar.%' OR key=?",
        'account_avatar.' + user.id,
      )
    ).map((s) => [s.key, s.value]),
  );
  const grace = Number(settings.grace_minutes ?? 5);
  const rosterOrder = Object.fromEntries(
    Object.entries(settings)
      .filter(([key]) => key.startsWith('roster_order.'))
      .map(([key, value]) => [key.slice('roster_order.'.length), parseRosterOrder(String(value))]),
  );
  // Fetch the day's assignments and attendance in batches; query count does not grow per employee.
  const candidatesAll = await all(
    `SELECT s.* FROM schedules s JOIN employees e ON e.id=s.employee_id WHERE s.state='published' AND s.work_date BETWEEN ? AND ? ${user.role === 'employee' ? 'AND s.employee_id=?' : 'AND e.active=1'} ORDER BY s.starts_at`,
    addDays(selected, -1),
    selected,
    ...(user.role === 'employee' ? [user.employee_id] : []),
  );
  const records = await all(
    `SELECT a.* FROM attendance_records a JOIN schedules s ON s.id=a.schedule_id WHERE s.work_date BETWEEN ? AND ? ${user.role === 'employee' ? 'AND a.employee_id=?' : ''}`,
    addDays(selected, -1),
    selected,
    ...(user.role === 'employee' ? [user.employee_id] : []),
  );
  const attendanceById = new Map(records.map((a) => [a.schedule_id, a]));
  const approved = await all(
    `SELECT employee_id,starts_on,ends_on FROM leave_requests WHERE status='approved' ${user.role === 'employee' ? 'AND employee_id=?' : ''}`,
    ...(user.role === 'employee' ? [user.employee_id] : []),
  );
  const onLeave = (employeeId: string, schedule?: Row) =>
    approved.some(
      (l) =>
        l.employee_id === employeeId &&
        overlaps(
          schedule?.starts_at || new Date(selected + 'T00:00:00+08:00').toISOString(),
          schedule?.ends_at || new Date(addDays(selected, 1) + 'T00:00:00+08:00').toISOString(),
          new Date(l.starts_on + 'T00:00:00+08:00').toISOString(),
          new Date(addDays(l.ends_on, 1) + 'T00:00:00+08:00').toISOString(),
        ),
    );
  const safeSchedule = (s: Row) => ({
    id: s.id,
    employee_id: s.employee_id,
    work_date: s.work_date,
    name: s.name,
    starts_at: s.starts_at,
    ends_at: s.ends_at,
    type: s.type,
    break_minutes: s.break_minutes,
    attendance_confirmation: s.attendance_confirmation || null,
  });
  const rows = employees.map((e) => {
    const candidates = candidatesAll.filter(
      (s) =>
        s.employee_id === e.id &&
        (s.work_date === selected ||
          s.ends_at > new Date(selected + 'T00:00:00+08:00').toISOString()),
    );
    const schedule =
      candidates.find(
        (s) =>
          s.type !== 'day_off' && s.starts_at <= now.toISOString() && s.ends_at > now.toISOString(),
      ) ||
      candidates.find((s) => {
        const a = attendanceById.get(s.id);
        return s.type !== 'day_off' && s.ends_at <= now.toISOString() && a?.time_in && !a.time_out;
      }) ||
      candidates.find((s) => s.type !== 'day_off' && s.starts_at > now.toISOString()) ||
      candidates.filter((s) => s.work_date === selected).at(-1) ||
      candidates.at(-1);
    const attendance = schedule ? attendanceById.get(schedule.id) : undefined;
    const effective = schedule ? effectiveSchedule(schedule, attendance) : undefined;
    const state = attendanceState(effective, attendance, onLeave(e.id, effective), now, grace);
    const shifts = candidates.map((s) => {
      const a = attendanceById.get(s.id),
        effective = effectiveSchedule(s, a);
      return {
        ...safeSchedule(effective),
        attendance: a
          ? {
              time_in: a.time_in,
              time_out: a.time_out,
              source: a.source,
              verified_at: a.verified_at,
            }
          : null,
        ...attendanceState(effective, a, onLeave(e.id, effective), now, grace),
      };
    });
    // Match the row to its displayed shift. Daily presence remains in the shifts history.
    return {
      ...e,
      schedule: effective ? safeSchedule(effective) : null,
      attendance: attendance
        ? {
            id: attendance.id,
            time_in: attendance.time_in,
            time_out: attendance.time_out,
            source: attendance.source,
            verified_at: attendance.verified_at,
            confirmation: attendance.confirmation,
          }
        : null,
      ...state,
      availability: selected === today(now) ? state.availability : 'Historical record',
      shifts,
    };
  });
  const result: Row = {
    access_version: 'it-account-management-v2',
    user: {
      id: user.id,
      name: user.name,
      avatar: readAccountAvatar(settings['account_avatar.' + user.id]),
      role: user.role,
      employee_id: user.employee_id,
      must_change: user.role === 'it' ? user.must_change : 0,
    },
    selected,
    today: today(now),
    server_time: now.toISOString(),
    rows,
    departments: await all('SELECT * FROM departments ORDER BY name'),
    grace_minutes: grace,
  };
  if (user.role !== 'employee') result.roster_order = rosterOrder;
  if (['monitor', 'it'].includes(user.role)) {
    const published = await all(
      `SELECT s.*,e.first_name||' '||e.last_name employee_name,e.code,d.name department,(SELECT a.confirmation FROM attendance_records a WHERE a.schedule_id=s.id) attendance_confirmation FROM schedules s JOIN employees e ON e.id=s.employee_id JOIN departments d ON d.id=e.department_id WHERE s.state='published' AND e.active=1 AND s.work_date BETWEEN ? AND ? ORDER BY s.starts_at`,
      addDays(selected, -7),
      addDays(selected, 35),
    );
    result.schedules = published.map((s) => ({
      ...safeSchedule(s),
      state: 'published',
      employee_name: s.employee_name,
      code: s.code,
      department: s.department,
    }));
    result.roster_settings = await all(
      'SELECT department_id,title,copy_label,notes FROM department_rosters',
    );
    result.roster_leaves = await all(
      "SELECT employee_id,starts_on,ends_on,status,'LEAVE' type_name FROM leave_requests WHERE status='approved' AND starts_on<=? AND ends_on>=?",
      addDays(selected, 35),
      addDays(selected, -7),
    );
  }
  if (!['monitor', 'it'].includes(user.role)) {
    result.schedules = await all(
      `SELECT s.*,e.first_name||' '||e.last_name employee_name,e.code,d.name department,EXISTS(SELECT 1 FROM attendance_records a WHERE a.schedule_id=s.id) attendance_locked,(SELECT a.confirmation FROM attendance_records a WHERE a.schedule_id=s.id) attendance_confirmation FROM schedules s JOIN employees e ON e.id=s.employee_id JOIN departments d ON d.id=e.department_id WHERE s.work_date BETWEEN ? AND ? ${user.role === 'employee' ? "AND s.employee_id=? AND s.state='published'" : ''} ORDER BY s.starts_at`,
      addDays(selected, -7),
      addDays(selected, 35),
      ...(user.role === 'employee' ? [user.employee_id] : []),
    );
    result.leaves = await all(
      `SELECT l.*,e.first_name||' '||e.last_name employee_name,e.code,t.name type_name FROM leave_requests l JOIN employees e ON e.id=l.employee_id JOIN leave_types t ON t.id=l.type_id ${user.role === 'employee' ? 'WHERE l.employee_id=?' : ''} ORDER BY l.submitted_at DESC`,
      ...(user.role === 'employee' ? [user.employee_id] : []),
    );
    result.leave_types = await all('SELECT * FROM leave_types WHERE active=1');
  }
  if (['admin', 'concierge'].includes(user.role)) {
    result.employees = await all(
      'SELECT e.*,d.name department,x.deleted_at FROM employees e JOIN departments d ON d.id=e.department_id LEFT JOIN employee_deletions x ON x.employee_id=e.id ORDER BY e.first_name',
    );
    result.templates = await all('SELECT * FROM shift_templates ORDER BY start_time');
    result.roster_settings = await all('SELECT * FROM department_rosters');
    result.audit = await all(
      'SELECT a.id,a.action,a.target_id,a.reason,a.created_at,u.name actor FROM audit_logs a JOIN users u ON u.id=a.user_id ORDER BY a.created_at DESC LIMIT 100',
    );
    result.retention_settings = {
      enabled: settings.retention_enabled === '1',
      months: Number(settings.retention_months || 3),
      threshold_percent: Number(settings.retention_threshold_percent || 80),
    };
  }
  if (user.role === 'it') {
    result.accounts = await all(
      "SELECT id,name,email,role,active,must_change FROM users WHERE employee_id IS NULL AND role IN('admin','concierge','it','monitor') ORDER BY name,email",
    );
  }
  if (user.role === 'employee') {
    result.profile = await one(
      'SELECT code,first_name,last_name,email,contact,position,hired_on FROM employees WHERE id=?',
      user.employee_id,
    );
    result.open_attendance =
      (await one(
        'SELECT a.schedule_id,a.time_in,s.name,s.work_date,s.ends_at FROM attendance_records a JOIN schedules s ON s.id=a.schedule_id WHERE a.employee_id=? AND a.time_in IS NOT NULL AND a.time_out IS NULL ORDER BY a.time_in DESC LIMIT 1',
        user.employee_id,
      )) || null;
  }
  return result;
}
export async function mutate(user: Row, action: string, data: Row, now = new Date()): Promise<Row> {
  assert(user.role !== 'it' || !user.must_change, 'Set your own password before continuing.', 403);
  assert(
    typeof action === 'string' && data && typeof data === 'object' && !Array.isArray(data),
    'Invalid form submission.',
  );
  const employeeActions = ['attendance.in', 'attendance.out', 'leave.submit', 'profile.save'];
  const adminActions = [
    'employee.save',
    'department.save',
    'roster.settings.save',
    'roster.reorder',
    'schedule.save',
    'schedule.delete',
    'schedule.state',
    'attendance.adjust',
    'leave.assign',
    'settings.save',
  ];
  if (action === 'account.avatar.save') requireRole(user, 'admin', 'concierge', 'it', 'monitor');
  else if (['employee.delete', 'employee.restore'].includes(action)) requireRole(user, 'admin');
  else if (
    ['account.password.set', 'account.login.set', 'employee.reset', 'department.delete'].includes(
      action,
    )
  )
    requireRole(user, 'it');
  else if (employeeActions.includes(action)) requireRole(user, 'employee');
  else if (adminActions.includes(action)) requireRole(user, 'admin', 'concierge');
  else if (action === 'leave.review') requireRole(user, 'admin', 'concierge', 'employee');
  else throw new AppError('Unknown action.', 404);
  const requiredIds: Record<string, string[]> = {
    'employee.save': ['department_id'],
    'employee.delete': ['id'],
    'employee.restore': ['id'],
    'employee.reset': ['id'],
    'account.password.set': ['id'],
    'account.login.set': ['id'],
    'department.delete': ['id'],
    'roster.settings.save': ['department_id'],
    'roster.reorder': ['department_id'],
    'schedule.save': ['employee_id'],
    'schedule.delete': ['id'],
    'schedule.state': ['id'],
    'attendance.in': ['schedule_id'],
    'attendance.out': ['schedule_id'],
    'attendance.adjust': ['schedule_id'],
    'leave.assign': ['employee_id', 'type_id'],
    'leave.submit': ['type_id'],
    'leave.review': ['id'],
  };
  for (const key of requiredIds[action] || [])
    assert(data[key] !== undefined, 'Choose a valid record.');
  for (const key of ['id', 'employee_id', 'department_id', 'schedule_id', 'type_id']) {
    if (data[key] !== undefined)
      assert(
        typeof data[key] === 'string' && data[key].length > 0 && data[key].length <= 100,
        'Choose a valid record.',
      );
  }
  return await transaction(async () => {
    if (action === 'account.avatar.save') {
      assert(
        Object.keys(data).every((key) => key === 'avatar'),
        'You can only change your own account icon.',
      );
      assert(
        validAccountAvatar(data.avatar),
        'Choose a valid icon or upload a JPG, PNG, or WebP picture.',
      );
      const avatar = { ...data.avatar };
      if (avatar.kind === 'photo') {
        try {
          avatar.photo = await normalizeAvatarPhoto(avatar.photo);
        } catch {
          throw new AppError(
            'This picture could not be read. Choose another JPG, PNG, or WebP picture.',
          );
        }
      }
      const key = 'account_avatar.' + user.id;
      await run(
        'INSERT INTO system_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
        key,
        JSON.stringify(avatar),
      );
      await audit(
        user,
        'account.icon_updated',
        user.id,
        null,
        avatar.kind === 'photo' ? { kind: 'photo' } : avatar,
      );
      return { message: 'Account icon updated.' };
    }
    if (action === 'employee.delete' || action === 'employee.restore') {
      requireRole(user, 'admin');
      const employee = await one('SELECT * FROM employees WHERE id=?', data.id);
      assert(employee, 'Employee not found.', 404);
      const account = await one('SELECT id,role FROM users WHERE employee_id=?', employee.id);
      assert(
        !account || account.role === 'employee',
        'Privileged accounts cannot be removed through employee management.',
        403,
      );
      const deletion = await one(
        'SELECT * FROM employee_deletions WHERE employee_id=?',
        employee.id,
      );
      if (action === 'employee.delete') {
        if (deletion) return { message: 'Employee is already deleted. History is preserved.' };
        await run(
          'INSERT INTO employee_deletions VALUES(?,?,?)',
          employee.id,
          user.id,
          now.toISOString(),
        );
        await run('UPDATE employees SET active=0 WHERE id=?', employee.id);
        if (account) {
          await run('UPDATE users SET active=0 WHERE id=?', account.id);
          await run('DELETE FROM sessions WHERE user_id=?', account.id);
        }
        await audit(
          user,
          'employee.deleted',
          employee.id,
          { active: employee.active },
          { active: 0, deleted_at: now.toISOString() },
          'Removed from the employee directory by Admin; schedule and attendance history preserved.',
        );
        return {
          message:
            'Employee deleted from the directory. Access revoked; schedule and attendance history preserved.',
        };
      }
      assert(deletion, 'This employee is not deleted.');
      const error = inputError('employee-id', employee.code, 'Employee ID');
      assert(!error, error + ' Edit the deleted employee before restoring.');
      assert(
        await one('SELECT id FROM departments WHERE id=? AND active=1', employee.department_id),
        'Restore the department before restoring this employee.',
      );
      await run('DELETE FROM employee_deletions WHERE employee_id=?', employee.id);
      await run('UPDATE employees SET active=1 WHERE id=?', employee.id);
      if (account) {
        await run('UPDATE users SET active=0 WHERE id=?', account.id);
        await run('DELETE FROM sessions WHERE user_id=?', account.id);
      }
      await audit(
        user,
        'employee.restored',
        employee.id,
        { active: 0, deleted_at: deletion.deleted_at },
        { active: 1 },
        'Employee restored by Admin.',
      );
      return {
        message: 'Employee restored and activated. Existing schedule history is available.',
      };
    }
    if (action === 'employee.save') {
      requireRole(user, 'admin', 'concierge');
      assert(
        data.role === undefined || data.role === 'employee',
        'Employee records cannot assign administrator or concierge access.',
        403,
      );
      const id = data.id || randomUUID(),
        old = data.id ? await one('SELECT * FROM employees WHERE id=?', id) : null;
      if (data.id) assert(old, 'Employee not found.', 404);
      const code = typedText(data.code, 'employee ID', 'employee-id', 40),
        first = typedText(data.first_name, 'first name', 'person-name', 80),
        last = typedText(data.last_name, 'last name', 'person-name', 80),
        email = text(data.email, 'email', 200).toLowerCase(),
        position = typedText(data.position, 'job position', 'letters', 120),
        contact = formatPhilippineMobile(
          typedText(data.contact ?? '', 'contact number', 'contact', 15, false),
        ),
        hired = date(data.hired_on);
      assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email address.');
      assert(
        await one('SELECT id FROM departments WHERE id=? AND active=1', data.department_id),
        'Select an active department.',
      );
      const active = data.active === false || data.active === 0 ? 0 : 1;
      if (
        old &&
        (await one('SELECT employee_id FROM employee_deletions WHERE employee_id=?', old.id))
      )
        assert(
          user.role === 'admin' && active === 0,
          'Only Admin can edit deleted employees. Use Restore to activate a deleted employee.',
          403,
        );
      if (old) {
        const account = await one('SELECT * FROM users WHERE employee_id=?', id);
        assert(
          !account || account.role === 'employee',
          'Administrator and concierge accounts cannot be changed through employee management.',
          403,
        );
        await run(
          'UPDATE employees SET code=?,first_name=?,last_name=?,department_id=?,position=?,email=?,contact=?,hired_on=?,active=? WHERE id=?',
          code,
          first,
          last,
          data.department_id,
          position,
          email,
          contact,
          hired,
          active,
          id,
        );
        if (account) {
          await run('UPDATE users SET name=?,active=0 WHERE id=?', `${first} ${last}`, account.id);
          await run('DELETE FROM sessions WHERE user_id=?', account.id);
        }
      } else {
        await run(
          'INSERT INTO employees VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          id,
          code,
          first,
          last,
          data.department_id,
          position,
          email,
          contact,
          hired,
          active,
          now.toISOString(),
        );
        await audit(user, 'employee.created', id, null, { code, active });
        return {
          message: 'Employee added as a staff record. No system login was created.',
        };
      }
      await audit(
        user,
        'employee.updated',
        id,
        { code: old.code, active: old.active },
        { code, active },
      );
      return { message: 'Employee updated.' };
    }
    if (action === 'employee.reset') {
      requireRole(user, 'it');
      throw new AppError('Employees are staff records and do not have system logins.', 403);
    }
    if (action === 'account.login.set') {
      requireRole(user, 'it');
      const loginName = text(data.login_name, 'login name', 200).toLowerCase();
      assert(
        !/[\s\x00-\x1f\x7f]/u.test(loginName),
        'Login names cannot contain spaces or control characters.',
      );
      const target = await one(
        "SELECT id,email FROM users WHERE id=? AND employee_id IS NULL AND role IN('admin','concierge','it','monitor')",
        data.id,
      );
      assert(target, 'Account not found.', 404);
      assert(
        !(await one(
          'SELECT id FROM users WHERE lower(email)=lower(?) AND id<>?',
          loginName,
          target.id,
        )),
        'This login name is already in use.',
        409,
      );
      if (target.email === loginName) return { message: 'Login name is already up to date.' };
      await run('UPDATE users SET email=? WHERE id=?', loginName, target.id);
      await run('DELETE FROM sessions WHERE user_id=?', target.id);
      await run(
        'DELETE FROM login_attempts WHERE key=? OR key=?',
        tokenHash(String(target.email).trim().toLowerCase()),
        tokenHash(loginName),
      );
      await audit(
        user,
        'account.login_updated',
        target.id,
        { login_name: target.email },
        { login_name: loginName },
        'Login name changed by IT',
      );
      return {
        message:
          target.id === user.id
            ? 'Your login name changed. Sign in again with the new login name and your existing password.'
            : 'Login name updated. The account must sign in again with its new login name and existing password.',
      };
    }
    if (action === 'account.password.set') {
      requireRole(user, 'it');
      assert(data.id !== user.id, 'Use Change password for your own IT password.');
      assert(
        typeof data.password === 'string' && !!data.password.trim() && data.password.length <= 256,
        'Enter a nonblank password.',
      );
      const target = await one(
        "SELECT id,password_hash FROM users WHERE id=? AND employee_id IS NULL AND role IN('admin','concierge','it','monitor')",
        data.id,
      );
      assert(target, 'Account not found.', 404);
      if (data.current_password !== undefined && data.current_password !== '') {
        assert(
          typeof data.current_password === 'string' && data.current_password.length <= 256,
          'Enter a valid current password.',
        );
        assert(
          verifyPassword(data.current_password, target.password_hash),
          'Current password is incorrect.',
        );
      }
      await run(
        'UPDATE users SET password_hash=?,must_change=0 WHERE id=?',
        hashPassword(data.password),
        target.id,
      );
      await run('DELETE FROM sessions WHERE user_id=?', target.id);
      const account = await one('SELECT email FROM users WHERE id=?', target.id);
      await run(
        'DELETE FROM login_attempts WHERE key=?',
        tokenHash(String(account.email).trim().toLowerCase()),
      );
      await audit(user, 'account.password_reset', target.id, null, null, 'Password set by IT');
      return { message: 'Password updated. Existing sessions for that account have been revoked.' };
    }
    if (action === 'department.delete') {
      requireRole(user, 'it');
      const department = await one('SELECT * FROM departments WHERE id=?', data.id);
      assert(department, 'Department not found.', 404);
      assert(
        !(await one('SELECT id FROM employees WHERE department_id=? AND active=1', data.id)),
        'Move or deactivate active employees before removing this department.',
      );
      await run('UPDATE departments SET active=0 WHERE id=?', data.id);
      await audit(
        user,
        'department.removed',
        data.id,
        { active: department.active },
        { active: 0 },
        'Removed by IT; history retained',
      );
      return {
        message:
          'Department removed from active use. Its employee and schedule history was preserved.',
      };
    }
    if (action === 'department.save') {
      requireRole(user, 'admin', 'concierge');
      const name = typedText(data.name, 'department name', 'letters', 100),
        id = data.id || randomUUID(),
        active = data.active === false || data.active === 0 ? 0 : 1;
      const old = await one('SELECT * FROM departments WHERE id=?', id);
      if (data.id) assert(old, 'Department not found.', 404);
      if (!active && old?.active !== 0) requireRole(user, 'it');
      if (!active)
        assert(
          !(await one('SELECT id FROM employees WHERE department_id=? AND active=1', id)),
          'Move or deactivate active employees before deactivating this department.',
        );
      await run(
        'INSERT INTO departments VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET name=excluded.name,active=excluded.active',
        id,
        name,
        active,
      );
      await audit(user, 'department.saved', id, old, { name, active });
      return { message: 'Department saved.' };
    }
    if (action === 'roster.reorder') {
      const department = await one(
        `SELECT id FROM departments WHERE id=?${isPostgres() ? ' FOR UPDATE' : ''}`,
        data.department_id,
      );
      assert(department, 'Department not found.', 404);
      const ids = data.employee_ids;
      assert(
        Array.isArray(ids) &&
          ids.length > 0 &&
          ids.length <= 1000 &&
          ids.every((id) => typeof id === 'string' && id.length > 0 && id.length <= 100) &&
          new Set(ids).size === ids.length,
        'Choose a valid employee row order.',
      );
      const key = 'roster_order.' + data.department_id;
      const saved = parseRosterOrder(
        (await one('SELECT value FROM system_settings WHERE key=?', key))?.value,
      );
      assert(
        JSON.stringify(data.previous_order) === JSON.stringify(saved),
        'The employee order changed on another device. Refresh the schedule and try again.',
        409,
      );
      const employees = await all(
        'SELECT id,first_name,last_name FROM employees WHERE department_id=?',
        data.department_id,
      );
      const allowed = new Set(employees.map((e) => e.id));
      assert(
        ids.every((id) => allowed.has(id)),
        'Every reordered employee must belong to this department.',
      );
      const current = sortRosterEmployees(
        { roster_order: { [data.department_id]: saved } },
        data.department_id,
        employees,
      ).map((e) => e.id);
      const next = mergeRosterOrder(current, ids);
      if (JSON.stringify(next) === JSON.stringify(current))
        return { message: 'Employee order is unchanged.' };
      await run(
        'INSERT INTO system_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
        key,
        JSON.stringify(next),
      );
      await audit(
        user,
        'roster.order.updated',
        data.department_id,
        { employee_ids: current },
        { employee_ids: next },
      );
      return { message: 'Employee row order saved.' };
    }
    if (action === 'roster.settings.save') {
      requireRole(user, 'admin', 'concierge');
      assert(
        await one('SELECT id FROM departments WHERE id=?', data.department_id),
        'Department not found.',
        404,
      );
      const title = text(data.title || '', 'schedule heading', 160, false),
        copyLabel = text(data.copy_label || '', 'copy label', 80, false),
        notes = text(data.notes || '', 'schedule notes', 2000, false);
      const old = await one(
        'SELECT * FROM department_rosters WHERE department_id=?',
        data.department_id,
      );
      await run(
        'INSERT INTO department_rosters VALUES(?,?,?,?,?,?) ON CONFLICT(department_id) DO UPDATE SET title=excluded.title,copy_label=excluded.copy_label,notes=excluded.notes,updated_by=excluded.updated_by,updated_at=excluded.updated_at',
        data.department_id,
        title,
        copyLabel,
        notes,
        user.id,
        now.toISOString(),
      );
      await audit(user, 'roster.settings.updated', data.department_id, old, {
        title,
        copy_label: copyLabel,
        notes,
      });
      return { message: 'Department schedule heading and notes saved.' };
    }
    if (action === 'schedule.save') {
      requireRole(user, 'admin', 'concierge');
      assert(
        await one('SELECT id FROM employees WHERE id=? AND active=1', data.employee_id),
        'Select an active employee.',
      );
      const id = data.id || randomUUID(),
        work = date(data.work_date),
        type = data.type || 'work',
        state = data.state || 'published';
      assert(
        ['work', 'day_off', 'holiday'].includes(type) &&
          ['draft', 'published', 'cancelled'].includes(state),
        'Choose valid schedule options.',
      );
      let bounds;
      try {
        bounds = shiftBounds(
          work,
          type === 'day_off' ? '00:00' : data.start_time,
          type === 'day_off' ? '00:00' : data.end_time,
        );
      } catch {
        throw new AppError('Enter a valid work date and shift times.');
      }
      const old = await one('SELECT * FROM schedules WHERE id=?', id);
      if (data.id) assert(old, 'Schedule not found.', 404);
      if (old && (await one('SELECT id FROM attendance_records WHERE schedule_id=?', id)))
        throw new AppError(
          'This shift has attendance. Preserve its history and use an attendance adjustment.',
        );
      assert(
        !(await one(
          "SELECT id FROM schedules WHERE employee_id=? AND id<>? AND state<>'cancelled' AND (((type='day_off' OR ?='day_off') AND work_date=?) OR (type<>'day_off' AND ?<>'day_off' AND starts_at<? AND ends_at>?))",
          data.employee_id,
          id,
          type,
          work,
          type,
          bounds.ends_at,
          bounds.starts_at,
        )) || state === 'cancelled',
        'This assignment overlaps an existing schedule.',
      );
      if (
        type !== 'day_off' &&
        state !== 'cancelled' &&
        (await approvedLeave(data.employee_id, bounds, work))
      )
        assert(
          data.acknowledge_leave === true,
          'This shift conflicts with approved leave. Confirm the conflict to continue.',
        );
      const name = text(
          data.name || (type === 'day_off' ? 'Day Off' : 'Custom Shift'),
          'shift name',
          100,
        ),
        remarks = text(data.remarks || '', 'remarks', 1000, false),
        breakMinutes = integer(
          data.break_minutes === undefined ? 60 : data.break_minutes,
          'Break duration',
        );
      assert(
        Number.isInteger(breakMinutes) &&
          breakMinutes >= 0 &&
          breakMinutes < (Date.parse(bounds.ends_at) - Date.parse(bounds.starts_at)) / 60000,
        'Break duration must be shorter than the shift.',
      );
      const purged =
        !old && state !== 'cancelled' ? await pruneForNewSchedule(user, id, now) : null;
      if (old)
        await run(
          'UPDATE schedules SET employee_id=?,work_date=?,name=?,starts_at=?,ends_at=?,break_minutes=?,type=?,state=?,remarks=?,updated_at=? WHERE id=?',
          data.employee_id,
          work,
          name,
          bounds.starts_at,
          bounds.ends_at,
          breakMinutes,
          type,
          state,
          remarks,
          now.toISOString(),
          id,
        );
      else
        await run(
          'INSERT INTO schedules VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
          id,
          data.employee_id,
          work,
          name,
          bounds.starts_at,
          bounds.ends_at,
          breakMinutes,
          type,
          state,
          remarks,
          user.id,
          now.toISOString(),
        );
      await audit(user, 'schedule.saved', id, old, {
        employee_id: data.employee_id,
        ...bounds,
        state,
      });
      return {
        message:
          (state === 'draft'
            ? 'Draft saved. Only Admin and Concierge can see it.'
            : 'Schedule saved.') +
          (purged
            ? ` Oldest completed schedule (${purged.work_date}) and its attendance were permanently removed under your storage policy.`
            : ''),
      };
    }
    if (action === 'schedule.delete') {
      requireRole(user, 'admin', 'concierge');
      const s = await one('SELECT * FROM schedules WHERE id=?', data.id);
      assert(s, 'Schedule not found.', 404);
      assert(
        !(await one('SELECT id FROM attendance_records WHERE schedule_id=?', s.id)),
        'This shift has recorded attendance. Use attendance corrections to preserve its history.',
      );
      if (s.state !== 'cancelled') {
        await run(
          "UPDATE schedules SET state='cancelled',updated_at=? WHERE id=?",
          now.toISOString(),
          s.id,
        );
        await audit(
          user,
          'schedule.removed',
          s.id,
          s,
          { ...s, state: 'cancelled' },
          'Removed from employee scheduling by administrator.',
        );
      }
      return { message: 'Schedule removed from the roster. Its history has been retained.' };
    }
    if (action === 'schedule.state') {
      requireRole(user, 'admin', 'concierge');
      const s = await one('SELECT * FROM schedules WHERE id=?', data.id);
      assert(s, 'Schedule not found.', 404);
      assert(['published', 'cancelled'].includes(data.state), 'Choose a valid schedule state.');
      assert(
        !(await one('SELECT id FROM attendance_records WHERE schedule_id=?', s.id)),
        'A recorded shift cannot be cancelled or republished.',
      );
      if (data.state === 'published' && s.type !== 'day_off')
        assert(
          !(await approvedLeave(s.employee_id, s, s.work_date)),
          'Approved leave conflicts with this shift. Edit it to acknowledge the conflict.',
        );
      await run(
        'UPDATE schedules SET state=?,updated_at=? WHERE id=?',
        data.state,
        now.toISOString(),
        s.id,
      );
      await audit(user, 'schedule.' + data.state, s.id, { state: s.state }, { state: data.state });
      return { message: 'Schedule ' + data.state + '.' };
    }
    if (action === 'attendance.in' || action === 'attendance.out') {
      requireRole(user, 'employee');
      const s = await one(
        "SELECT * FROM schedules WHERE id=? AND employee_id=? AND state='published' AND type<>'day_off'",
        data.schedule_id,
        user.employee_id,
      );
      assert(s, 'Assigned shift not found.', 404);
      const existing = await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id);
      if (action === 'attendance.in') {
        assert(!existing, 'Attendance is already recorded for this shift.');
        assert(
          now.getTime() >= Date.parse(s.starts_at) - 30 * 60000 &&
            now.getTime() < Date.parse(s.ends_at),
          'Time In is available from 30 minutes before your shift until it ends.',
        );
        assert(
          !(await one(
            'SELECT id FROM attendance_records WHERE employee_id=? AND time_in IS NOT NULL AND time_out IS NULL',
            user.employee_id,
          )),
          'A previous attendance record is still open. Time out first or ask an administrator to correct it.',
        );
        await run(
          'INSERT INTO attendance_records VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
          randomUUID(),
          s.id,
          user.employee_id,
          now.toISOString(),
          null,
          null,
          'self',
          null,
          null,
          '',
          s.starts_at,
          s.ends_at,
        );
      } else {
        assert(existing?.time_in, 'Record Time In before recording Time Out.');
        assert(!existing.time_out, 'Time Out is already recorded.');
        await run(
          'UPDATE attendance_records SET time_out=? WHERE id=?',
          now.toISOString(),
          existing.id,
        );
      }
      await audit(user, action, s.id, null, { recorded_at: now.toISOString() });
      return {
        message:
          action === 'attendance.in'
            ? 'Time In recorded. Attendance is self-reported.'
            : 'Time Out recorded. Your availability is now Off Duty.',
      };
    }
    if (action === 'attendance.adjust') {
      requireRole(user, 'admin', 'concierge');
      const reason = text(data.reason, 'correction reason', 1000),
        s = await one(
          "SELECT * FROM schedules WHERE id=? AND state='published' AND type<>'day_off'",
          data.schedule_id,
        );
      assert(s, 'Published work shift not found.');
      const old = await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id);
      if (data.confirmation === 'automatic') {
        assert(
          old?.confirmation === 'absent' && !old.time_in && !old.time_out,
          'Only an absence without recorded timestamps can be removed to enable shift editing.',
        );
        const removed = await run(
          "DELETE FROM attendance_records WHERE id=? AND confirmation='absent' AND time_in IS NULL AND time_out IS NULL",
          old.id,
        );
        assert(
          Number(removed.changes) === 1,
          'Attendance changed on another device. Refresh and try again.',
          409,
        );
        await audit(user, 'attendance.absence_cleared', s.id, old, null, reason);
        return { message: 'Absence removed. You can now edit or delete the schedule.' };
      }
      assert(
        ['present', 'absent', 'verify'].includes(data.confirmation),
        'Choose a valid correction.',
      );
      if (data.confirmation === 'verify') {
        assert(old?.time_in, 'There is no recorded attendance to verify.');
        await run(
          'UPDATE attendance_records SET verified_by=?,verified_at=?,remarks=? WHERE id=?',
          user.id,
          now.toISOString(),
          reason,
          old.id,
        );
      } else {
        assert(
          data.confirmation !== 'absent' || !old?.time_in || data.clear_times === true,
          'An employee with Time In cannot be marked absent. Correct the attendance record first.',
        );
        const parseTime = (v: unknown) => {
          if (!v) return null;
          const parsed = new Date(text(v, 'attendance timestamp', 50));
          assert(
            Number.isFinite(parsed.getTime()) && parsed <= now,
            'Attendance timestamps must be valid and cannot be in the future.',
          );
          return parsed.toISOString();
        };
        const timeIn =
            data.clear_times === true
              ? null
              : data.time_in
                ? parseTime(data.time_in)
                : old?.time_in || null,
          timeOut =
            data.clear_times === true
              ? null
              : data.time_out
                ? parseTime(data.time_out)
                : old?.time_out || null;
        assert(
          data.confirmation !== 'absent' || !timeIn,
          'Absence cannot include a Time In. Clear timestamps explicitly to correct an erroneous record.',
        );
        assert(!timeOut || (!!timeIn && timeOut >= timeIn), 'Time Out must follow Time In.');
        await run(
          'INSERT INTO attendance_records VALUES(?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT(schedule_id) DO UPDATE SET time_in=excluded.time_in,time_out=excluded.time_out,confirmation=excluded.confirmation,source=excluded.source,verified_by=excluded.verified_by,verified_at=excluded.verified_at,remarks=excluded.remarks',
          old?.id || randomUUID(),
          s.id,
          s.employee_id,
          timeIn,
          timeOut,
          data.confirmation,
          'admin',
          user.id,
          now.toISOString(),
          reason,
          old?.scheduled_start || s.starts_at,
          old?.scheduled_end || s.ends_at,
        );
      }
      await audit(
        user,
        'attendance.adjusted',
        s.id,
        old,
        await one('SELECT * FROM attendance_records WHERE schedule_id=?', s.id),
        reason,
      );
      return { message: 'Attendance updated with an audit record.' };
    }
    if (action === 'leave.assign') {
      requireRole(user, 'admin', 'concierge');
      const employee = await one(
        'SELECT id FROM employees WHERE id=? AND active=1',
        data.employee_id,
      );
      assert(employee, 'Select an active employee.');
      assert(
        employee.id !== user.employee_id,
        'Another administrator must assign your own approved leave.',
        403,
      );
      const start = date(data.starts_on),
        end = date(data.ends_on),
        reason = text(data.reason, 'leave reason', 2000);
      assert(end >= start, 'End date must be on or after start date.');
      assert(
        await one('SELECT id FROM leave_types WHERE id=? AND active=1', data.type_id),
        'Select a leave type.',
      );
      const old = data.id
        ? await one(
            "SELECT * FROM leave_requests WHERE id=? AND employee_id=? AND status='approved'",
            data.id,
            employee.id,
          )
        : null;
      if (data.id) assert(old, 'Approved leave assignment not found.', 404);
      assert(
        !(await one(
          "SELECT id FROM leave_requests WHERE id<>? AND employee_id=? AND status IN('pending','approved') AND starts_on<=? AND ends_on>=?",
          old?.id || '',
          employee.id,
          end,
          start,
        )),
        'This employee already has pending or approved leave for these dates. Review it in Leave Management.',
      );
      const startAt = new Date(start + 'T00:00:00+08:00').toISOString(),
        endAt = new Date(addDays(end, 1) + 'T00:00:00+08:00').toISOString();
      const conflicts = await all(
        "SELECT s.*,EXISTS(SELECT 1 FROM attendance_records a WHERE a.schedule_id=s.id) attendance_locked FROM schedules s WHERE employee_id=? AND state<>'cancelled' AND starts_at<? AND ends_at>?",
        employee.id,
        endAt,
        startAt,
      );
      assert(
        !conflicts.some((s) => s.attendance_locked),
        'Leave cannot replace shifts with recorded attendance. Review those records in Attendance Monitoring.',
      );
      assert(
        !conflicts.length || data.replace_conflicting_schedules === true,
        'This leave overlaps scheduled work or OFF days. Confirm replacing overlapping assignments to continue.',
      );
      for (const s of conflicts) {
        await run(
          "UPDATE schedules SET state='cancelled',updated_at=? WHERE id=?",
          now.toISOString(),
          s.id,
        );
        await audit(
          user,
          'schedule.replaced_by_leave',
          s.id,
          s,
          { ...s, state: 'cancelled' },
          'Replaced with approved leave by administrator.',
        );
      }
      const id = old?.id || randomUUID();
      if (old)
        await run(
          'UPDATE leave_requests SET type_id=?,starts_on=?,ends_on=?,reason=?,reviewed_by=?,reviewed_at=? WHERE id=?',
          data.type_id,
          start,
          end,
          reason,
          user.id,
          now.toISOString(),
          id,
        );
      else
        await run(
          'INSERT INTO leave_requests VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          id,
          employee.id,
          data.type_id,
          start,
          end,
          reason,
          'approved',
          now.toISOString(),
          user.id,
          now.toISOString(),
          'Assigned by administrator from employee scheduling.',
        );
      await audit(user, old ? 'leave.assignment.updated' : 'leave.assigned', id, old, {
        employee_id: employee.id,
        type_id: data.type_id,
        starts_on: start,
        ends_on: end,
        status: 'approved',
      });
      return {
        message: 'Approved leave saved. The roster and employee availability have been updated.',
      };
    }
    if (action === 'leave.submit') {
      requireRole(user, 'employee');
      const start = date(data.starts_on),
        end = date(data.ends_on),
        reason = text(data.reason, 'leave reason', 2000);
      assert(end >= start, 'End date must be on or after start date.');
      assert(start >= today(now), 'New leave requests cannot start in the past.');
      assert(
        await one('SELECT id FROM leave_types WHERE id=? AND active=1', data.type_id),
        'Select a leave type.',
      );
      assert(
        !(await one(
          "SELECT id FROM leave_requests WHERE employee_id=? AND status IN('pending','approved') AND starts_on<=? AND ends_on>=?",
          user.employee_id,
          end,
          start,
        )),
        'You already have pending or approved leave in this date range.',
      );
      const id = randomUUID();
      await run(
        'INSERT INTO leave_requests VALUES(?,?,?,?,?,?,?,?,?,?,?)',
        id,
        user.employee_id,
        data.type_id,
        start,
        end,
        reason,
        'pending',
        now.toISOString(),
        null,
        null,
        '',
      );
      await audit(user, 'leave.submitted', id, null, {
        starts_on: start,
        ends_on: end,
        status: 'pending',
      });
      return {
        message: 'Leave request submitted for approval. Attendance is unchanged until approval.',
      };
    }
    if (action === 'leave.review') {
      const l = await one('SELECT * FROM leave_requests WHERE id=?', data.id);
      assert(l, 'Leave request not found.', 404);
      if (user.role === 'employee') {
        assert(
          l.employee_id === user.employee_id &&
            l.status === 'pending' &&
            data.status === 'cancelled',
          'You may only cancel your own pending leave.',
          403,
        );
      } else {
        requireRole(user, 'admin', 'concierge');
        assert(
          ['approved', 'rejected', 'cancelled'].includes(data.status),
          'Choose a valid decision.',
        );
        assert(
          l.status === 'pending' || (l.status === 'approved' && data.status === 'cancelled'),
          'This request has already been reviewed.',
        );
        assert(
          l.employee_id !== user.employee_id,
          'Another administrator must review your own leave.',
          403,
        );
      }
      if (data.status === 'approved')
        assert(
          !(await one(
            "SELECT id FROM leave_requests WHERE id<>? AND employee_id=? AND status='approved' AND starts_on<=? AND ends_on>=?",
            l.id,
            l.employee_id,
            l.ends_on,
            l.starts_on,
          )),
          'This conflicts with another approved leave request.',
        );
      const note = text(data.review_note || '', 'review note', 1000, false);
      await run(
        'UPDATE leave_requests SET status=?,reviewed_by=?,reviewed_at=?,review_note=? WHERE id=?',
        data.status,
        user.id,
        now.toISOString(),
        note,
        l.id,
      );
      await audit(
        user,
        'leave.' + data.status,
        l.id,
        { status: l.status },
        { status: data.status },
        note,
      );
      return { message: 'Leave request ' + data.status + '.' };
    }
    if (action === 'profile.save') {
      requireRole(user, 'employee');
      const contact = formatPhilippineMobile(
        typedText(data.contact ?? '', 'contact number', 'contact', 15, false),
      );
      await run('UPDATE employees SET contact=? WHERE id=?', contact, user.employee_id);
      await audit(user, 'profile.updated', user.employee_id, null, { field: 'contact' });
      return { message: 'Contact information saved.' };
    }
    if (action === 'settings.save') {
      requireRole(user, 'admin', 'concierge');
      const grace = integer(data.grace_minutes, 'Grace period');
      assert(
        Number.isInteger(grace) && grace >= 0 && grace <= 60,
        'Grace period must be between 0 and 60 minutes.',
      );
      if (data.retention_enabled !== undefined) {
        assert(typeof data.retention_enabled === 'boolean', 'Choose a valid cleanup option.');
        const months = integer(data.retention_months, 'History retention months');
        assert(months >= 3 && months <= 120, 'Keep between 3 and 120 calendar months of history.');
        for (const [key, value] of [
          ['retention_enabled', data.retention_enabled ? '1' : '0'],
          ['retention_months', String(months)],
        ])
          await run(
            'INSERT INTO system_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',
            key,
            value,
          );
        await audit(user, 'settings.retention_updated', 'retention', null, {
          enabled: data.retention_enabled,
          months,
          threshold_percent: 80,
        });
      }
      await run("UPDATE system_settings SET value=? WHERE key='grace_minutes'", String(grace));
      await audit(user, 'settings.updated', 'grace_minutes', null, { value: grace });
      return { message: 'Attendance grace period updated.' };
    }
    throw new AppError('Unknown action.', 404);
  });
}
