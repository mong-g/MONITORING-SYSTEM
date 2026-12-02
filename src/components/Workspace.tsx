'use client';
import ValidatedForm from './ValidatedForm';
import ContactNumberInput from './ContactNumberInput';
import { fetchWithTimeout, readApiResponse } from '@/lib/client-api';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import Brand from './Brand';
import Watermark from './Watermark';
import DepartmentRoster from './DepartmentRoster';
import ScheduleEditor from './ScheduleEditor';
import AdminLeaveEditor from './AdminLeaveEditor';
import AccountPasswordManager from './AccountPasswordManager';
import AccountAvatar from './AccountAvatar';
import AccountAvatarEditor from './AccountAvatarEditor';
import PasswordInput from './PasswordInput';
import Modal from './Modal';
import { companyCutoff } from '@/lib/roster';
import {
  Activity,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  DoorOpen,
  Eye,
  FileClock,
  Hexagon,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  RefreshCw,
  Search,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  Users,
  X,
  Building2,
  Sun,
  Moon,
  KeyRound,
  Pencil,
  Ban,
  Trash2,
  CircleCheck,
  CircleAlert,
  Radio,
} from 'lucide-react';
import { addDays, today, isPresentOnWorkDate, type Row } from '@/lib/domain';
type Icon = typeof Users;
const nav: Record<string, { view: string; label: string; icon: Icon }[]> = {
  monitor: [
    { view: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { view: 'schedules', label: 'Department schedules', icon: CalendarDays },
    { view: 'departments', label: 'Department directory', icon: Building2 },
  ],
  admin: [
    { view: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { view: 'employees', label: 'Employees', icon: Users },
    { view: 'departments', label: 'Departments', icon: Building2 },
    { view: 'schedules', label: 'Employee scheduling', icon: CalendarDays },
    { view: 'leave', label: 'Leave management', icon: DoorOpen },
    { view: 'audit', label: 'Audit trail', icon: ShieldCheck },
    { view: 'settings', label: 'System settings', icon: Settings2 },
  ],
  concierge: [
    { view: 'dashboard', label: 'Overview', icon: LayoutDashboard },
    { view: 'employees', label: 'Employees', icon: Users },
    { view: 'departments', label: 'Departments', icon: Building2 },
    { view: 'schedules', label: 'Employee scheduling', icon: CalendarDays },
    { view: 'leave', label: 'Leave management', icon: DoorOpen },
    { view: 'audit', label: 'Audit trail', icon: ShieldCheck },
    { view: 'settings', label: 'System settings', icon: Settings2 },
  ],
  employee: [
    { view: 'dashboard', label: 'My overview', icon: LayoutDashboard },
    { view: 'schedules', label: 'My schedule', icon: CalendarDays },
    { view: 'attendance', label: 'My attendance', icon: FileClock },
    { view: 'leave', label: 'Leave requests', icon: DoorOpen },
    { view: 'profile', label: 'My profile', icon: Users },
  ],
};
nav.it = [...nav.monitor, { view: 'accounts', label: 'Account management', icon: KeyRound }];
const colors: Record<string, string> = {
  Present: 'green',
  'Currently On Duty': 'green',
  Absent: 'red',
  'On Leave': 'purple',
  'Day Off': 'gray',
  'Upcoming Shift': 'blue',
  Unconfirmed: 'orange',
  'No Schedule': 'gray',
  'Off Duty': 'gray',
  'Not Yet On Duty': 'blue',
  'Attendance Unconfirmed': 'orange',
  'Shift Ended · Unconfirmed': 'orange',
  'Review Required': 'red',
  Unavailable: 'red',
  'Availability Unknown': 'gray',
  'Historical record': 'gray',
  pending: 'orange',
  approved: 'green',
  rejected: 'red',
  cancelled: 'gray',
  draft: 'orange',
  published: 'green',
  Active: 'green',
  Deactivated: 'gray',
};
function Badge({ value }: { value: string }) {
  return (
    <span className={`badge ${colors[value] || 'gray'}`}>
      <i />
      {value}
    </span>
  );
}
function Avatar({ row, large = false }: { row: Row; large?: boolean }) {
  return (
    <span
      className={`avatar ${large ? 'large' : ''} tone-${(row.first_name?.charCodeAt(0) || 0) % 5}`}
    >
      {row.first_name?.[0]}
      {row.last_name?.[0]}
    </span>
  );
}
function time(v?: string) {
  return v
    ? new Intl.DateTimeFormat('en-PH', {
        timeZone: 'Asia/Manila',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      }).format(new Date(v))
    : '—';
}
function shortDate(v: string) {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    month: 'short',
    day: 'numeric',
  }).format(new Date(v.length === 10 ? v + 'T12:00:00+08:00' : v));
}
function fullDate(v: string) {
  return new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(v.length === 10 ? v + 'T12:00:00+08:00' : v));
}
function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label>
      {label}
      {children}
    </label>
  );
}
function localInput(v?: string) {
  if (!v) return '';
  const d = new Date(new Date(v).getTime() + 8 * 3600000);
  return d.toISOString().slice(0, 16);
}
export default function Workspace({ initial, view }: { initial: Row; view: string }) {
  const [data, setData] = useState(initial),
    [selected, setSelected] = useState(() =>
      initial.user.role !== 'employee' && view === 'schedules'
        ? companyCutoff(initial.selected).start
        : initial.selected,
    ),
    [now, setNow] = useState(initial.server_time),
    [connected, setConnected] = useState(false),
    [error, setError] = useState(''),
    [syncError, setSyncError] = useState(''),
    [toast, setToast] = useState(''),
    [busy, setBusy] = useState(false),
    [search, setSearch] = useState(''),
    [department, setDepartment] = useState(initial.department_filter || ''),
    [status, setStatus] = useState(''),
    [duty, setDuty] = useState(''),
    [page, setPage] = useState(0),
    [modal, setModal] = useState<Row | null>(null),
    [mobile, setMobile] = useState(false),
    [scheduleView, setScheduleView] = useState(
      initial.user.role !== 'employee' ? 'roster' : 'week',
    ),
    [showRemovedSchedules, setShowRemovedSchedules] = useState(false),
    [showDeletedEmployees, setShowDeletedEmployees] = useState(false),
    [lastSync, setLastSync] = useState(initial.server_time);
  const user = data.user,
    admin = ['admin', 'concierge'].includes(user.role),
    employee = user.role === 'employee',
    monitor = ['monitor', 'it'].includes(user.role),
    it = user.role === 'it';
  const selectedRef = useRef(selected);
  const clockAnchor = useRef({
    serverMs: Date.parse(initial.server_time),
    measuredAt: performance.now(),
  });
  selectedRef.current = selected;
  const requestId = useRef(0);
  const mutationPending = useRef(false);
  const refresh = useCallback(async () => {
    const id = ++requestId.current;
    try {
      const requestedDate = selectedRef.current;
      const r = await fetchWithTimeout(`/api/data?date=${requestedDate}`, { cache: 'no-store' });
      if (r.status === 401) {
        window.location.href = '/login';
        return;
      }
      const next = await readApiResponse(r, true);
      if (id === requestId.current && requestedDate === selectedRef.current) {
        setData(next);
        clockAnchor.current = {
          serverMs: Date.parse(next.server_time),
          measuredAt: performance.now(),
        };
        setNow(next.server_time);
        setLastSync(next.server_time);
        setSyncError('');
        setConnected(true);
      }
    } catch (e) {
      if (id === requestId.current) {
        setSyncError((e as Error).message);
        setConnected(false);
      }
    }
  }, []);
  useEffect(() => {
    void refresh();
    setPage(0);
  }, [selected, refresh]);
  useEffect(() => {
    const update = () => {
      if (document.visibilityState === 'visible') void refresh();
    };
    document.addEventListener('visibilitychange', update);
    window.addEventListener('online', update);
    const timer = setInterval(() => {
      const { serverMs, measuredAt } = clockAnchor.current;
      setNow(new Date(serverMs + performance.now() - measuredAt).toISOString());
    }, 1000);
    const backup = setInterval(update, 15000);
    return () => {
      document.removeEventListener('visibilitychange', update);
      window.removeEventListener('online', update);
      clearInterval(timer);
      clearInterval(backup);
    };
  }, [refresh]);
  useEffect(() => {
    setPage(0);
  }, [search, department, status, duty]);
  useEffect(() => {
    setSearch('');
    setStatus('');
    setDuty('');
    setDepartment(initial.department_filter || '');
    setPage(0);
  }, [view, initial.department_filter]);
  useEffect(() => {
    if (view === 'dashboard') setSelected(initial.today);
  }, [view, initial.today]);
  useEffect(() => {
    const serverDay = today(new Date(now));
    if (view === 'dashboard' && selected === data.today && serverDay !== data.today)
      setSelected(serverDay);
  }, [view, selected, data.today, now]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(''), 5500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  function removeSchedule(row: Row) {
    setModal({
      kind: 'confirm',
      title: 'Delete this schedule?',
      description:
        'This removes the assignment from the roster. Its cancelled record and audit history are retained.',
      action: 'schedule.delete',
      payload: { id: row.id },
    });
  }
  function closeModal() {
    if (mutationPending.current) return;
    setModal(null);
    setError('');
  }
  function removeLeave(row: Row) {
    setModal({
      kind: 'confirm',
      title: 'Remove this approved leave?',
      description:
        'This cancels the leave and removes its roster label. Previously replaced shifts stay cancelled; add a new shift if the employee will work.',
      action: 'leave.review',
      payload: {
        id: row.id,
        status: 'cancelled',
        review_note: 'Removed from employee scheduling by administrator.',
      },
    });
  }
  async function action(name: string, payload: Row) {
    if (mutationPending.current) return false;
    mutationPending.current = true;
    setBusy(true);
    setError('');
    try {
      const r = await fetchWithTimeout('/api/action', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: name, data: payload }),
      });
      const result = await readApiResponse(r, true);
      setToast(result.message);
      setModal(
        result.temporary_password
          ? { kind: 'credential', password: result.temporary_password }
          : null,
      );
      await refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      mutationPending.current = false;
      setBusy(false);
    }
  }
  async function auth(path: string, payload: Row = {}) {
    if (mutationPending.current) return;
    mutationPending.current = true;
    setError('');
    setBusy(true);
    try {
      const r = await fetchWithTimeout('/api/auth/' + path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await readApiResponse(r, true);
      if (path === 'logout') window.location.href = '/login';
      else {
        setToast(result.message);
        setModal(null);
        await refresh();
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      mutationPending.current = false;
      setBusy(false);
    }
  }
  const rows: Row[] = data.rows;
  const filtered = useMemo(
    () =>
      rows.filter(
        (r) =>
          (!search ||
            `${r.first_name} ${r.last_name} ${r.code} ${r.position}`
              .toLowerCase()
              .includes(search.toLowerCase())) &&
          (!department || r.department_id === department) &&
          (!status ||
            (status === 'Scheduled'
              ? r.shifts.some((s: Row) => s.type !== 'day_off')
              : status === 'Present'
                ? isPresentOnWorkDate(r, selected)
                : r.status === status)) &&
          (!duty || r.availability === duty),
      ),
    [rows, search, department, status, duty, selected],
  );
  const onDuty = rows.filter((r) => r.availability === 'Currently On Duty').length,
    present = rows.filter((r) => isPresentOnWorkDate(r, selected)).length,
    scheduled = rows.filter((r) => r.shifts.some((s: Row) => s.type !== 'day_off')).length;
  useEffect(() => {
    setPage((current) => Math.min(current, Math.max(0, Math.ceil(filtered.length / 8) - 1)));
  }, [filtered.length]);
  const metrics = [
    { label: 'Active employees', count: rows.length, icon: Users, color: 'gold', filter: '' },
    {
      label: 'Scheduled',
      count: scheduled,
      icon: CalendarDays,
      color: 'blue',
      filter: 'Scheduled',
    },
    { label: 'Present today', count: present, icon: CheckCheck, color: 'green', filter: 'Present' },
    { label: 'Currently on duty', count: onDuty, icon: Radio, color: 'green', filter: 'duty' },
    {
      label: 'On leave',
      count: rows.filter((r) => r.status === 'On Leave').length,
      icon: DoorOpen,
      color: 'purple',
      filter: 'On Leave',
    },
  ];
  const title =
    view === 'dashboard' || (!employee && ['availability', 'attendance'].includes(view))
      ? employee
        ? 'My workday'
        : 'Employee availability'
      : nav[user.role].find((n) => n.view === view)?.label || 'Overview';
  const availabilityView = ['dashboard', 'availability', 'attendance'].includes(view) && !employee;
  const activeFilters = !!(search || department || status || duty),
    current = selected === data.today;
  const myRow = rows[0];
  const myShifts = (data.schedules || []).filter(
    (s: Row) =>
      s.type !== 'day_off' &&
      s.state === 'published' &&
      s.starts_at <= new Date(Date.parse(now) + 30 * 60000).toISOString() &&
      s.ends_at > now,
  );
  const openShift = data.open_attendance;
  const [attendanceHistory, setAttendanceHistory] = useState<Row[] | null>(null);
  const [attendanceHistoryError, setAttendanceHistoryError] = useState(false);
  const [storage, setStorage] = useState<Row | null>(null);
  useEffect(() => {
    if (!admin || view !== 'settings') return;
    let cancelled = false;
    fetchWithTimeout('/api/storage', { cache: 'no-store' })
      .then((r) => readApiResponse(r, true))
      .then((value) => {
        if (!cancelled) setStorage(value);
      })
      .catch(() => {
        if (!cancelled) setStorage({ unavailable: true });
      });
    return () => {
      cancelled = true;
    };
  }, [admin, view]);
  useEffect(() => {
    if (employee && view === 'attendance') {
      let cancelled = false;
      Promise.all(
        Array.from({ length: 14 }, (_, i) =>
          fetchWithTimeout('/api/data?date=' + addDays(data.today, -i), { cache: 'no-store' }).then(
            (r) => readApiResponse(r, true),
          ),
        ),
      )
        .then((records) => {
          if (!cancelled) setAttendanceHistoryError(false);
          if (!cancelled)
            setAttendanceHistory(
              records.flatMap((d) =>
                (d.rows || []).flatMap((r: Row) =>
                  r.shifts
                    .filter((s: Row) => s.work_date === d.selected)
                    .map((s: Row) => ({ ...s, date: d.selected })),
                ),
              ),
            );
        })
        .catch(() => {
          if (!cancelled) {
            setAttendanceHistory(null);
            setAttendanceHistoryError(true);
            setError('Could not load attendance history. Refresh to try again.');
          }
        });
      return () => {
        cancelled = true;
      };
    }
  }, [employee, view, data.today, lastSync.slice(0, 16)]);
  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobile ? 'is-open' : ''}`}>
        <Link className="brand" href={`/${user.role}/dashboard`}>
          <Brand />
        </Link>
        <div className="workspace-label">
          {user.role === 'concierge'
            ? 'CONCIERGE WORKSPACE'
            : admin
              ? 'ADMINISTRATION'
              : employee
                ? 'EMPLOYEE PORTAL'
                : 'DEPARTMENT MONITORING'}
        </div>
        <nav>
          {nav[user.role].map((n) => (
            <Link
              key={n.view}
              className={
                view === n.view ||
                (!employee &&
                  n.view === 'dashboard' &&
                  ['availability', 'attendance'].includes(view))
                  ? 'nav-item active'
                  : 'nav-item'
              }
              href={`/${user.role}/${n.view}`}
              onClick={() => setMobile(false)}
            >
              <n.icon size={19} />
              {n.label}
              {n.view === 'leave' &&
                admin &&
                data.leaves?.filter((l: Row) => l.status === 'pending').length > 0 && (
                  <span className="nav-count">
                    {data.leaves.filter((l: Row) => l.status === 'pending').length}
                  </span>
                )}
            </Link>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="operations">
            <span className="live-dot" />
            <strong>Always connected.</strong>
            <p>
              Supporting every shift,
              <br />
              around the clock.
            </p>
            <div>
              24 / 7 <span>OPERATIONS</span>
            </div>
          </div>
          <button className="nav-item" onClick={() => auth('logout')} disabled={busy}>
            <LogOut size={18} /> Sign out
          </button>
          <div className="user-card">
            <button
              className="account-avatar-button"
              aria-label="Change your account icon"
              title="Change your account icon"
              disabled={busy || (it && !!user.must_change)}
              onClick={() => {
                setError('');
                setModal({ kind: 'accountAvatar' });
              }}
            >
              <AccountAvatar name={user.name} avatar={user.avatar} />
              <Pencil size={10} className="avatar-edit-mark" />
            </button>
            <div>
              <strong>{user.name}</strong>
              <small>
                {user.role === 'concierge'
                  ? 'Concierge'
                  : admin
                    ? 'Administrator'
                    : employee
                      ? 'Employee'
                      : it
                        ? 'IT security'
                        : 'View only'}
                <ShieldCheck size={12} />
              </small>
            </div>
          </div>
        </div>
      </aside>
      {mobile && <div className="sidebar-backdrop" onClick={() => setMobile(false)} />}
      <div className="workspace">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Open navigation"
              onClick={() => setMobile(!mobile)}
            >
              <Menu size={22} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <strong>{title}</strong>
          </div>
          <div className="topbar-right">
            <span className="timezone">PHILIPPINE STANDARD TIME</span>
            <strong className="clock">
              {time(now)} <span>PHT</span>
            </strong>
            <button
              className="account-avatar-button top-avatar-button"
              aria-label="Change your account icon"
              title="Change your account icon"
              disabled={busy || (it && !!user.must_change)}
              onClick={() => {
                setError('');
                setModal({ kind: 'accountAvatar' });
              }}
            >
              <AccountAvatar name={user.name} avatar={user.avatar} />
            </button>
          </div>
        </header>
        <main className="main-content">
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                {monitor
                  ? 'DEPARTMENT MONITORING'
                  : admin
                    ? 'OPERATIONS AT A GLANCE'
                    : 'EMPLOYEE PORTAL'}
              </div>
              <h1>
                {title}
                <span className="title-dot">.</span>
              </h1>
              <p>
                {employee
                  ? 'Your schedule, attendance, and time away. All together.'
                  : view === 'dashboard' || view === 'availability'
                    ? 'The right people. The right place. Right now.'
                    : view === 'schedules'
                      ? monitor
                        ? 'View published department schedules, including overnight operations.'
                        : 'Plan every shift with clarity, including overnight operations.'
                      : view === 'leave'
                        ? 'Manage time away with a clear approval history.'
                        : 'A connected view of your people and operations.'}
              </p>
            </div>
            <div className="heading-actions">
              <span className={`sync-badge ${connected ? '' : 'disconnected'}`}>
                <span />
                {connected ? 'Updates every 15s' : 'Reconnecting'}
              </span>
              {admin && ['employees', 'departments'].includes(view) && (
                <button
                  className="primary"
                  onClick={() =>
                    setModal({
                      kind: view === 'employees' ? 'employee' : 'department',
                    })
                  }
                >
                  <Plus size={17} />
                  {view === 'employees' ? 'Add employee' : 'Add department'}
                </button>
              )}
              {employee && view === 'leave' && (
                <button className="primary" onClick={() => setModal({ kind: 'leave' })}>
                  <Plus size={17} />
                  Request leave
                </button>
              )}
            </div>
          </div>
          {(error || syncError) && (
            <div className="error page-error" role="alert">
              <CircleAlert size={18} />
              <span>{error || syncError}</span>
              <button
                aria-label="Dismiss error"
                onClick={() => {
                  setError('');
                  setSyncError('');
                }}
              >
                <X size={16} />
              </button>
            </div>
          )}
          {!connected && (
            <div className="stale-warning">
              <Activity size={16} /> Live synchronization is reconnecting. Displayed information may
              be outdated. Last sync: {time(lastSync)}.
            </div>
          )}
          {it && !!user.must_change && (
            <div className="first-password">
              <KeyRound />
              <div>
                <strong>Set your personal password</strong>
                <p>Your account uses a temporary password. Set a new one to continue.</p>
              </div>
              <button className="primary" onClick={() => setModal({ kind: 'password' })}>
                Set password
              </button>
            </div>
          )}
          {availabilityView && (
            <>
              <section className="overview-banner">
                <div className="banner-icon">
                  <Radio size={25} />
                </div>
                <div>
                  <span className="eyebrow">
                    {current ? 'LIVE WORKFORCE VISIBILITY' : 'HISTORICAL ATTENDANCE'}
                  </span>
                  <h2>
                    {current ? (
                      <>
                        {onDuty} {onDuty === 1 ? 'person' : 'people'} on duty.{' '}
                        <span>Every shift accounted for.</span>
                      </>
                    ) : (
                      'A clear view of the day.'
                    )}
                  </h2>
                  <p>
                    {current
                      ? 'Approved shifts count as present automatically. Admin and Concierge can record exceptions.'
                      : 'Current availability is hidden for past and future dates.'}
                  </p>
                </div>
                <div className="banner-date">
                  <CalendarDays size={18} />
                  <span>{fullDate(selected)}</span>
                </div>
                <div className="banner-art" aria-hidden="true">
                  <Hexagon />
                  <Hexagon />
                </div>
              </section>
              <section className="metrics" aria-label="Attendance summary">
                {metrics.map((m) => (
                  <button
                    key={m.label}
                    className={`metric ${m.filter === 'duty' ? (duty ? 'selected' : '') : status === m.filter && m.filter ? 'selected' : ''}`}
                    onClick={() => {
                      setStatus(m.filter === 'duty' ? '' : m.filter);
                      setDuty(m.filter === 'duty' ? 'Currently On Duty' : '');
                    }}
                  >
                    <div className="metric-top">
                      <span>{m.label === 'Present today' && !current ? 'Present' : m.label}</span>
                      <m.icon size={17} className={`text-${m.color}`} />
                    </div>
                    <div className="metric-number">
                      {m.filter === 'duty' && !current ? '—' : m.count.toString().padStart(2, '0')}
                      <span className={`metric-mark ${m.color}`} />
                    </div>
                    <div className="metric-note">
                      {m.filter === 'duty'
                        ? 'Active approved shift'
                        : m.filter === 'Present'
                          ? 'Approved shift or recorded attendance'
                          : m.filter === 'Scheduled'
                            ? 'Published work assignments'
                            : m.filter === 'On Leave'
                              ? 'Approved requests only'
                              : 'Across all departments'}
                    </div>
                  </button>
                ))}
              </section>
              <div className="supplemental-counts">
                <button
                  onClick={() => {
                    setStatus('Absent');
                    setDuty('');
                  }}
                >
                  <i className="red" />
                  {rows.filter((r) => r.status === 'Absent').length} absent
                </button>
                <button
                  onClick={() => {
                    setStatus('Day Off');
                    setDuty('');
                  }}
                >
                  <i className="gray" />
                  {rows.filter((r) => r.status === 'Day Off').length} day off
                </button>
                <button
                  onClick={() => {
                    setStatus('Upcoming Shift');
                    setDuty('');
                  }}
                >
                  <i className="blue" />
                  {rows.filter((r) => r.status === 'Upcoming Shift').length} upcoming shifts
                </button>
                <span>
                  <ShieldCheck size={13} />
                  {monitor ? 'View-only access' : 'Authorized operational access'}
                </span>
              </div>
              <div className="attendance-grid">
                <section className="panel roster-panel">
                  <div className="panel-title">
                    <div>
                      <h2>
                        {view === 'attendance' ? 'Daily attendance' : 'Employee directory'}{' '}
                        <span className="count-chip">{filtered.length}</span>
                      </h2>
                      <p>
                        {current
                          ? 'Live attendance and current duty status'
                          : 'Attendance and schedules for the selected date'}
                      </p>
                    </div>
                    <button
                      className="icon-button"
                      onClick={() => refresh()}
                      aria-label="Refresh data"
                    >
                      <RefreshCw size={17} />
                    </button>
                  </div>
                  <div className="date-toolbar">
                    <div className="date-picker">
                      <button
                        aria-label="Previous day"
                        onClick={() => setSelected(addDays(selected, -1))}
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <label>
                        <CalendarDays size={16} />
                        <input
                          type="date"
                          aria-label="Attendance date"
                          value={selected}
                          onChange={(e) => {
                            if (e.target.value) setSelected(e.target.value);
                          }}
                        />
                      </label>
                      <button
                        aria-label="Next day"
                        onClick={() => setSelected(addDays(selected, 1))}
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>
                    <button className="subtle-button" onClick={() => setSelected(data.today)}>
                      Today
                    </button>
                    <span className="last-sync">Synced {time(lastSync)}</span>
                  </div>
                  <div className="filters">
                    <div className="search-field">
                      <Search size={17} />
                      <input
                        aria-label="Search employees"
                        placeholder="Search name, employee ID, or position…"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                      />
                      {search && (
                        <button aria-label="Clear search" onClick={() => setSearch('')}>
                          <X size={14} />
                        </button>
                      )}
                    </div>
                    <div className="filter-select">
                      <Building2 size={15} />
                      <select
                        aria-label="Filter department"
                        value={department}
                        onChange={(e) => setDepartment(e.target.value)}
                      >
                        <option value="">All departments</option>
                        {data.departments
                          .filter((d: Row) => d.active)
                          .map((d: Row) => (
                            <option value={d.id} key={d.id}>
                              {d.name}
                            </option>
                          ))}
                      </select>
                    </div>
                    <div className="filter-select">
                      <SlidersHorizontal size={15} />
                      <select
                        aria-label="Filter attendance status"
                        value={status}
                        onChange={(e) => setStatus(e.target.value)}
                      >
                        <option value="">All statuses</option>
                        {[
                          'Scheduled',
                          'Present',
                          'Absent',
                          'On Leave',
                          'Day Off',
                          'Upcoming Shift',
                          'Unconfirmed',
                          'No Schedule',
                        ].map((s) => (
                          <option key={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                    <select
                      aria-label="Filter availability"
                      className="duty-filter"
                      value={duty}
                      onChange={(e) => setDuty(e.target.value)}
                    >
                      <option value="">All availability</option>
                      {[
                        'Currently On Duty',
                        'Off Duty',
                        'Not Yet On Duty',
                        'Attendance Unconfirmed',
                        'Shift Ended · Unconfirmed',
                        'On Leave',
                        'Day Off',
                        'Review Required',
                      ].map((s) => (
                        <option key={s}>{s}</option>
                      ))}
                    </select>
                  </div>
                  {activeFilters && (
                    <div className="filter-summary">
                      <span>Showing {filtered.length} matching employees</span>
                      <button
                        onClick={() => {
                          setSearch('');
                          setDepartment('');
                          setStatus('');
                          setDuty('');
                        }}
                      >
                        Clear filters <X size={12} />
                      </button>
                    </div>
                  )}
                  <div className="table-scroll">
                    <table className="employee-table">
                      <thead>
                        <tr>
                          <th>EMPLOYEE</th>
                          <th>DEPARTMENT / POSITION</th>
                          <th>WORK SCHEDULE</th>
                          <th>ATTENDANCE</th>
                          <th>CURRENT AVAILABILITY</th>
                          <th aria-label="Details" />
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.slice(page * 8, (page + 1) * 8).map((r) => (
                          <tr
                            key={r.id}
                            onClick={() => setModal({ kind: 'detail', row: r })}
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') setModal({ kind: 'detail', row: r });
                            }}
                          >
                            <td>
                              <div className="person-cell">
                                <Avatar row={r} />
                                <div>
                                  <strong>
                                    {r.first_name} {r.last_name}
                                  </strong>
                                  <small>{r.code}</small>
                                </div>
                              </div>
                            </td>
                            <td>
                              <strong className="cell-primary">{r.department}</strong>
                              <small>{r.position}</small>
                            </td>
                            <td>
                              <strong className="cell-primary">
                                {r.schedule?.type === 'day_off'
                                  ? 'Day Off'
                                  : r.schedule
                                    ? `${time(r.schedule.starts_at)} – ${time(r.schedule.ends_at)}`
                                    : 'No assigned shift'}
                              </strong>
                              <small>
                                {r.schedule?.name || '—'}
                                {r.schedule && r.schedule.work_date !== selected
                                  ? ' · Previous day'
                                  : ''}
                              </small>
                            </td>
                            <td>
                              <Badge value={r.status} />
                              <small className="attendance-time">
                                {r.attendance?.time_in
                                  ? `In ${time(r.attendance.time_in)}${r.attendance.time_out ? ' · Out ' + time(r.attendance.time_out) : ''}`
                                  : r.status === 'Present'
                                    ? r.presence_source === 'schedule'
                                      ? 'Automatic · approved schedule'
                                      : 'Administrator verified'
                                    : r.status === 'Unconfirmed'
                                      ? 'Awaiting confirmation'
                                      : r.punctuality || ''}
                              </small>
                            </td>
                            <td>
                              <span
                                className={`duty-label text-${colors[r.availability] || 'gray'}`}
                              >
                                <i />
                                {r.availability === 'Currently On Duty'
                                  ? 'On duty now'
                                  : r.availability}
                              </span>
                              {r.conflict && (
                                <small className="text-red">Attendance conflicts with leave</small>
                              )}
                            </td>
                            <td>
                              <ChevronRight size={16} />
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {filtered.length === 0 && (
                      <div className="empty">
                        <Search />
                        <h3>{rows.length ? 'No matching employees' : 'No employees added yet'}</h3>
                        <p>
                          {rows.length
                            ? 'Try a different search or clear your filters.'
                            : admin
                              ? 'Add your employees to their departments to get started.'
                              : 'Employees will appear after the administrator adds them.'}
                        </p>
                      </div>
                    )}
                  </div>
                  <div className="table-footer">
                    <span>
                      Showing {filtered.length ? page * 8 + 1 : 0}–
                      {Math.min((page + 1) * 8, filtered.length)} of {filtered.length} employees
                    </span>
                    <div>
                      <button
                        className="icon-button"
                        aria-label="Previous page"
                        disabled={page === 0}
                        onClick={() => setPage(page - 1)}
                      >
                        <ChevronLeft size={16} />
                      </button>
                      <span>
                        {page + 1} / {Math.max(1, Math.ceil(filtered.length / 8))}
                      </span>
                      <button
                        className="icon-button"
                        aria-label="Next page"
                        disabled={(page + 1) * 8 >= filtered.length}
                        onClick={() => setPage(page + 1)}
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>
                  </div>
                </section>
                <aside className="insights">
                  <section className="panel department-panel">
                    <div className="panel-title">
                      <div>
                        <h2>On duty by department</h2>
                        <p>{current ? 'Available right now' : 'Available on today’s view'}</p>
                      </div>
                      <Building2 size={19} />
                    </div>
                    <div className="department-bars">
                      {data.departments
                        .filter((d: Row) => d.active && rows.some((r) => r.department_id === d.id))
                        .map((d: Row) => {
                          const total = rows.filter((r) => r.department_id === d.id).length,
                            n = rows.filter(
                              (r) =>
                                r.department_id === d.id && r.availability === 'Currently On Duty',
                            ).length;
                          return (
                            <button
                              key={d.id}
                              onClick={() => {
                                setDepartment(d.id);
                                setDuty('');
                              }}
                            >
                              <div>
                                <span>{d.name}</span>
                                <strong>
                                  {current ? n : '—'}
                                  <small> / {total}</small>
                                </strong>
                              </div>
                              <span className="bar-track">
                                <span style={{ width: `${(n / total) * 100}%` }} />
                              </span>
                            </button>
                          );
                        })}
                    </div>
                    <div className="panel-footnote">
                      <span className="live-dot" />
                      Counts include active overnight shifts.
                    </div>
                  </section>
                  <section className="duty-note">
                    <ShieldCheck size={22} />
                    <h3>Automatic shift attendance</h3>
                    <p>
                      Approved shifts count as present once they start and on duty during shift
                      hours. Absence, approved leave, days off, and Time Out override automatic
                      duty.
                    </p>
                    <span>SCHEDULE BASED · ADMIN CAN CORRECT</span>
                  </section>
                </aside>
              </div>
            </>
          )}
          {employee && view === 'dashboard' && (
            <>
              <section className="employee-hero panel">
                <div>
                  <span className="eyebrow">{fullDate(data.today)}</span>
                  <h2>Hello, {user.name.split(' ')[0]}.</h2>
                  <p>Here’s where your workday stands.</p>
                  <div className="inline-badges">
                    <Badge value={myRow?.status || 'No Schedule'} />
                    <Badge value={myRow?.availability || 'Availability Unknown'} />
                  </div>
                </div>
                <div className="shift-clock">
                  <Clock3 size={24} />
                  <strong>
                    {myRow?.schedule
                      ? time(myRow.schedule.starts_at) + ' – ' + time(myRow.schedule.ends_at)
                      : 'No assigned shift'}
                  </strong>
                  <span>
                    {myRow?.schedule?.name || 'Contact your administrator for scheduling.'}
                  </span>
                  <div className="button-row">
                    <button
                      className="primary"
                      disabled={
                        busy ||
                        !myShifts.length ||
                        !!openShift ||
                        !!myRow?.attendance?.time_in ||
                        !!user.must_change
                      }
                      onClick={() => action('attendance.in', { schedule_id: myShifts[0]?.id })}
                    >
                      <Check size={17} />
                      Time In
                    </button>
                    <button
                      className="secondary"
                      disabled={busy || !openShift || !!user.must_change}
                      onClick={() =>
                        action('attendance.out', { schedule_id: openShift?.schedule_id })
                      }
                    >
                      <LogOut size={17} />
                      Time Out
                    </button>
                  </div>
                  <small>
                    {openShift && openShift.ends_at < now
                      ? 'Previous shift is still open · Time Out to close it'
                      : 'Server-recorded time · Self-report does not verify location'}
                  </small>
                </div>
              </section>
              <div className="two-columns">
                <section className="panel">
                  <div className="panel-title">
                    <h2>Coming up next</h2>
                    <CalendarDays size={19} />
                  </div>
                  <div className="schedule-agenda">
                    {data.schedules
                      .filter((s: Row) => s.starts_at > now)
                      .slice(0, 5)
                      .map((s: Row) => (
                        <div key={s.id}>
                          <div className="agenda-date">{shortDate(s.work_date)}</div>
                          <div>
                            <strong>{s.name}</strong>
                            <small>
                              {time(s.starts_at)} – {time(s.ends_at)}
                            </small>
                          </div>
                          <Badge value={s.type === 'day_off' ? 'Day Off' : 'Upcoming Shift'} />
                        </div>
                      ))}
                  </div>
                </section>
                <section className="panel">
                  <div className="panel-title">
                    <h2>Time away</h2>
                    <DoorOpen size={19} />
                  </div>
                  <div className="leave-summary">
                    {['pending', 'approved', 'rejected'].map((s) => (
                      <div key={s}>
                        <strong>{data.leaves.filter((l: Row) => l.status === s).length}</strong>
                        <Badge value={s} />
                      </div>
                    ))}
                  </div>
                </section>
              </div>
            </>
          )}
          {view === 'employees' && admin && (
            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>
                    People directory{' '}
                    <span className="count-chip">
                      {
                        data.employees.filter((e: Row) => !e.deleted_at || showDeletedEmployees)
                          .length
                      }
                    </span>
                  </h2>
                  <p>Manage staff details, departments, and employee status.</p>
                  {user.role === 'admin' && (
                    <label className="checkbox-label">
                      <input
                        type="checkbox"
                        checked={showDeletedEmployees}
                        onChange={(event) => setShowDeletedEmployees(event.target.checked)}
                      />
                      Show deleted employees
                    </label>
                  )}
                </div>
                <div className="search-field">
                  <Search size={17} />
                  <input
                    aria-label="Search employee directory"
                    placeholder="Search employees…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>EMPLOYEE</th>
                      <th>DEPARTMENT</th>
                      <th>CONTACT EMAIL</th>
                      <th>EMPLOYEE STATUS</th>
                      <th>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.employees
                      .filter(
                        (e: Row) =>
                          (!e.deleted_at || showDeletedEmployees) &&
                          `${e.first_name} ${e.last_name} ${e.code}`
                            .toLowerCase()
                            .includes(search.toLowerCase()),
                      )
                      .map((e: Row) => (
                        <tr key={e.id}>
                          <td>
                            <div className="person-cell">
                              <Avatar row={e} />
                              <div>
                                <strong>
                                  {e.first_name} {e.last_name}
                                </strong>
                                <small>{e.code}</small>
                              </div>
                            </div>
                          </td>
                          <td>
                            {e.department}
                            <small>{e.position}</small>
                          </td>
                          <td>{e.email}</td>
                          <td>
                            <Badge
                              value={e.deleted_at ? 'Deleted' : e.active ? 'Active' : 'Deactivated'}
                            />
                            <small>
                              {e.deleted_at
                                ? 'History retained'
                                : e.active
                                  ? 'Active employee'
                                  : 'Deactivated'}
                            </small>
                          </td>
                          <td>
                            <div className="button-row">
                              <button
                                className="subtle-button"
                                onClick={() => setModal({ kind: 'employee', row: e })}
                              >
                                <Pencil size={15} />
                                Edit
                              </button>
                              {user.role === 'admin' && (
                                <button
                                  className={`subtle-button ${e.deleted_at ? '' : 'text-red'}`}
                                  disabled={busy}
                                  aria-label={`${e.deleted_at ? 'Restore' : 'Delete'} employee ${e.first_name} ${e.last_name}`}
                                  onClick={() =>
                                    setModal({
                                      kind: 'confirm',
                                      title: e.deleted_at
                                        ? 'Restore this employee?'
                                        : 'Delete this employee?',
                                      description: e.deleted_at
                                        ? `Restore ${e.first_name} ${e.last_name} to the directory as an active employee?`
                                        : `Remove ${e.first_name} ${e.last_name} from the employee directory? Schedule, attendance, leave, and audit history will be preserved. You can restore them using Show deleted employees.`,
                                      action: e.deleted_at ? 'employee.restore' : 'employee.delete',
                                      payload: { id: e.id },
                                    })
                                  }
                                >
                                  {!e.deleted_at && <Trash2 size={15} />}
                                  {e.deleted_at ? 'Restore' : 'Delete'}
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          {view === 'employees' &&
            admin &&
            !data.employees.some((e: Row) => !e.deleted_at || showDeletedEmployees) && (
              <section className="panel empty">
                <Users />
                <h3>Add your first employee</h3>
                <p>Enter employee names and details manually, then assign their department.</p>
              </section>
            )}
          {view === 'departments' && (
            <div className="department-cards">
              {data.departments
                .filter((d: Row) => admin || it || d.active)
                .map((d: Row) => {
                  const es = (data.employees || rows).filter(
                    (e: Row) => e.department_id === d.id && e.active,
                  );
                  return (
                    <section className="panel department-card" key={d.id}>
                      <div className="department-card-top">
                        <span className="department-icon">
                          <Building2 size={23} />
                        </span>
                        {admin && (
                          <button
                            aria-label={`Edit ${d.name}`}
                            className="icon-button"
                            onClick={() => setModal({ kind: 'department', row: d })}
                          >
                            <Pencil size={16} />
                          </button>
                        )}
                      </div>
                      <h2>{d.name}</h2>
                      <p>
                        {es.length} active employees{!d.active ? ' · Deactivated' : ''}
                      </p>
                      {it && !!d.active && (
                        <button
                          className="secondary"
                          onClick={() =>
                            setModal({
                              kind: 'confirm',
                              title: 'Delete department?',
                              description:
                                'This removes the department from active use and preserves employee and schedule history. Move or deactivate active employees first.',
                              action: 'department.delete',
                              payload: { id: d.id },
                            })
                          }
                        >
                          Delete department
                        </button>
                      )}
                      {!es.length && (
                        <div className="department-people">
                          <small>No employees assigned yet.</small>
                        </div>
                      )}
                      <div className="department-card-footer">
                        <span className="text-green">
                          {
                            rows.filter(
                              (r) =>
                                r.department_id === d.id && r.availability === 'Currently On Duty',
                            ).length
                          }{' '}
                          on duty now
                        </span>
                        <Link href={`/${user.role}/dashboard?department=${d.id}`}>
                          View directory
                        </Link>
                      </div>
                    </section>
                  );
                })}
            </div>
          )}
          {view === 'schedules' && (
            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>{employee ? 'My schedule' : 'Department working schedule'}</h2>
                  <p>Philippine time · Overnight shifts continue into the next date.</p>
                </div>
                <div className="segmented">
                  {!employee && (
                    <button
                      className={scheduleView === 'roster' ? 'active' : ''}
                      onClick={() => setScheduleView('roster')}
                    >
                      Department roster
                    </button>
                  )}
                  <button
                    className={scheduleView === 'week' ? 'active' : ''}
                    onClick={() => setScheduleView('week')}
                  >
                    Week
                  </button>
                  <button
                    className={scheduleView === 'list' ? 'active' : ''}
                    onClick={() => setScheduleView('list')}
                  >
                    List
                  </button>
                </div>
              </div>
              {admin && scheduleView === 'list' && (
                <label className="checkbox-label schedule-history-toggle">
                  <input
                    type="checkbox"
                    checked={showRemovedSchedules}
                    onChange={(e) => setShowRemovedSchedules(e.target.checked)}
                  />
                  Show removed schedules
                </label>
              )}
              {scheduleView !== 'roster' && (
                <div className="date-toolbar">
                  <div className="date-picker">
                    <button
                      aria-label="Previous week"
                      onClick={() => setSelected(addDays(selected, -7))}
                    >
                      <ChevronLeft size={17} />
                    </button>
                    <label>
                      <CalendarDays size={16} />
                      <input
                        type="date"
                        aria-label="Week starting date"
                        value={selected}
                        onChange={(e) => {
                          if (e.target.value) setSelected(e.target.value);
                        }}
                      />
                    </label>
                    <button
                      aria-label="Next week"
                      onClick={() => setSelected(addDays(selected, 7))}
                    >
                      <ChevronRight size={17} />
                    </button>
                  </div>
                  <button className="subtle-button" onClick={() => setSelected(data.today)}>
                    Today
                  </button>
                </div>
              )}
              {!employee && scheduleView === 'roster' ? (
                <DepartmentRoster
                  data={data}
                  readOnly={monitor}
                  start={selected}
                  onStartChange={setSelected}
                  busy={busy}
                  onSaveSettings={(values) => action('roster.settings.save', values)}
                  onReorder={(values) => action('roster.reorder', values)}
                  onRemove={removeSchedule}
                  onInactiveEmployee={(row) => setModal({ kind: 'inactiveEmployee', row })}
                  onAbsent={(row) =>
                    setModal({
                      kind: 'adjust',
                      row,
                      confirmation:
                        row.attendance_confirmation === 'absent' ? 'automatic' : 'absent',
                    })
                  }
                  onLeave={(row) => setModal({ kind: 'adminLeave', row })}
                  onEdit={(row) =>
                    setModal({
                      kind: monitor || row.attendance_locked ? 'shiftDetail' : 'schedule',
                      row,
                      roster: true,
                    })
                  }
                />
              ) : scheduleView === 'week' ? (
                <div className="week-calendar">
                  {Array.from({ length: 7 }, (_, i) => addDays(selected, i)).map((date) => (
                    <div
                      className={`calendar-day ${date === data.today ? 'today' : ''}`}
                      key={date}
                    >
                      <div className="day-heading">
                        <small>
                          {new Intl.DateTimeFormat('en-PH', { weekday: 'short' }).format(
                            new Date(date + 'T12:00:00'),
                          )}
                        </small>
                        <strong>{date.slice(-2)}</strong>
                      </div>
                      <div className="day-shifts">
                        {data.schedules
                          .filter((s: Row) => s.work_date === date && s.state !== 'cancelled')
                          .map((s: Row) => (
                            <button
                              className={`shift-event ${s.type === 'day_off' ? 'off' : ''} ${s.state === 'draft' ? 'draft' : ''}`}
                              key={s.id}
                              onClick={() =>
                                setModal({
                                  kind: admin && !s.attendance_locked ? 'schedule' : 'shiftDetail',
                                  row: s,
                                })
                              }
                            >
                              <span>
                                {time(s.starts_at)} – {time(s.ends_at)}
                              </span>
                              <strong>{admin ? s.employee_name : s.name}</strong>
                              <small>
                                {admin ? s.name : s.department}
                                {s.state === 'draft' ? ' · Draft' : ''}
                              </small>
                            </button>
                          ))}
                        {admin && (
                          <button
                            className="add-shift"
                            aria-label={`Add shift for ${date}`}
                            onClick={() => setModal({ kind: 'schedule', row: { work_date: date } })}
                          >
                            <Plus size={15} />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>EMPLOYEE</th>
                        <th>WORK DATE</th>
                        <th>SHIFT</th>
                        <th>STATUS</th>
                        {admin && <th>ACTIONS</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {data.schedules
                        .filter((s: Row) => showRemovedSchedules || s.state !== 'cancelled')
                        .map((s: Row) => (
                          <tr key={s.id}>
                            <td>
                              <strong>{s.employee_name}</strong>
                              <small>
                                {s.code} · {s.department}
                              </small>
                            </td>
                            <td>{shortDate(s.work_date)}</td>
                            <td>
                              {s.name}
                              <small>
                                {time(s.starts_at)} – {time(s.ends_at)}
                                {s.ends_at.slice(0, 10) !== s.starts_at.slice(0, 10)
                                  ? ' · Overnight'
                                  : ''}
                              </small>
                            </td>
                            <td>
                              <Badge value={s.state} />
                            </td>
                            {admin && (
                              <td>
                                <div className="button-row">
                                  <button
                                    className="subtle-button"
                                    disabled={!!s.attendance_locked}
                                    onClick={() => setModal({ kind: 'schedule', row: s })}
                                  >
                                    Edit
                                  </button>
                                  {s.state === 'draft' && (
                                    <button
                                      className="subtle-button"
                                      disabled={busy}
                                      onClick={() =>
                                        action('schedule.state', { id: s.id, state: 'published' })
                                      }
                                    >
                                      Publish
                                    </button>
                                  )}
                                  {s.state !== 'cancelled' && (
                                    <button
                                      className="icon-button"
                                      aria-label="Delete schedule"
                                      title={
                                        s.attendance_locked
                                          ? 'Recorded attendance protects this shift.'
                                          : 'Delete schedule'
                                      }
                                      disabled={busy || !!s.attendance_locked}
                                      onClick={() => removeSchedule(s)}
                                    >
                                      <Ban size={16} />
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
          {view === 'leave' && !monitor && (
            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>
                    {admin ? 'Leave requests' : 'My leave requests'}{' '}
                    <span className="count-chip">{data.leaves.length}</span>
                  </h2>
                  <p>Pending requests do not change attendance or availability.</p>
                </div>
                <select
                  aria-label="Filter leave requests"
                  value={status}
                  onChange={(e) => setStatus(e.target.value)}
                >
                  <option value="">All requests</option>
                  {['pending', 'approved', 'rejected', 'cancelled'].map((s) => (
                    <option key={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      {admin && <th>EMPLOYEE</th>}
                      <th>LEAVE TYPE</th>
                      <th>DATES</th>
                      <th>REASON</th>
                      <th>STATUS</th>
                      <th>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.leaves
                      .filter((l: Row) => !status || l.status === status)
                      .map((l: Row) => (
                        <tr key={l.id}>
                          {admin && (
                            <td>
                              <strong>{l.employee_name}</strong>
                              <small>{l.code}</small>
                            </td>
                          )}
                          <td>
                            {l.type_name}
                            <small>Submitted {shortDate(l.submitted_at)}</small>
                          </td>
                          <td>
                            {shortDate(l.starts_on)} – {shortDate(l.ends_on)}
                            <small>{l.starts_on.slice(0, 4)} · Full day</small>
                          </td>
                          <td className="reason-cell">
                            {l.reason}
                            {l.review_note && <small>Review: {l.review_note}</small>}
                          </td>
                          <td>
                            <Badge value={l.status} />
                          </td>
                          <td>
                            {admin && l.status === 'pending' ? (
                              <div className="button-row">
                                <button
                                  className="subtle-button text-green"
                                  onClick={() =>
                                    setModal({ kind: 'review', row: l, decision: 'approved' })
                                  }
                                >
                                  <Check size={15} />
                                  Approve
                                </button>
                                <button
                                  className="subtle-button text-red"
                                  onClick={() =>
                                    setModal({ kind: 'review', row: l, decision: 'rejected' })
                                  }
                                >
                                  Reject
                                </button>
                              </div>
                            ) : l.status === 'pending' || (admin && l.status === 'approved') ? (
                              <button
                                className="subtle-button"
                                onClick={() =>
                                  setModal({
                                    kind: 'confirm',
                                    title: 'Cancel leave request?',
                                    description:
                                      'The decision will be recorded in the leave history.',
                                    action: 'leave.review',
                                    payload: { id: l.id, status: 'cancelled' },
                                  })
                                }
                              >
                                Cancel
                              </button>
                            ) : (
                              <span className="muted">
                                Reviewed {l.reviewed_at ? shortDate(l.reviewed_at) : '—'}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
                {!data.leaves.length && (
                  <div className="empty">
                    <DoorOpen />
                    <h3>No leave requests yet</h3>
                    <p>Your requests and decisions will appear here.</p>
                  </div>
                )}
              </div>
            </section>
          )}
          {employee && view === 'attendance' && (
            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>My attendance history</h2>
                  <p>Last 14 days · Original scheduled times are preserved.</p>
                </div>
                <FileClock size={20} />
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>WORK DATE</th>
                      <th>SHIFT</th>
                      <th>TIME IN</th>
                      <th>TIME OUT</th>
                      <th>ATTENDANCE</th>
                      <th>VERIFICATION</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(attendanceHistory || []).map((s) => (
                      <tr key={s.id}>
                        <td>{shortDate(s.work_date)}</td>
                        <td>
                          {s.name}
                          <small>
                            {time(s.starts_at)} – {time(s.ends_at)}
                          </small>
                        </td>
                        <td>{time(s.attendance?.time_in)}</td>
                        <td>{time(s.attendance?.time_out)}</td>
                        <td>
                          <Badge value={s.status} />
                          <small>{s.punctuality}</small>
                        </td>
                        <td>
                          {s.attendance?.verified_at
                            ? 'Administrator verified'
                            : s.attendance?.time_in
                              ? 'Self-reported'
                              : s.presence_source === 'schedule'
                                ? 'Automatic · approved schedule'
                                : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {attendanceHistory === null && (
                  <div className="empty">
                    {attendanceHistoryError
                      ? 'History could not be loaded. Refresh to try again.'
                      : 'Loading history…'}
                  </div>
                )}
                {attendanceHistory?.length === 0 && (
                  <div className="empty">No assigned shifts in the last 14 days.</div>
                )}
              </div>
            </section>
          )}
          {view === 'accounts' && it && (
            <AccountPasswordManager
              accounts={data.accounts || []}
              currentId={user.id}
              error={error}
              onClearError={() => setError('')}
              busy={busy}
              onSave={(values) => action('account.password.set', values)}
              onSaveLogin={(values) => action('account.login.set', values)}
              onOwnPassword={() => setModal({ kind: 'password' })}
            />
          )}
          {view === 'audit' && admin && (
            <section className="panel">
              <div className="panel-title">
                <div>
                  <h2>Activity & audit trail</h2>
                  <p>Latest 100 actions · Append-only history</p>
                </div>
                <ShieldCheck size={20} />
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>DATE / TIME</th>
                      <th>PERFORMED BY</th>
                      <th>ACTION</th>
                      <th>RECORD</th>
                      <th>REASON</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.audit.map((a: Row) => (
                      <tr key={a.id}>
                        <td>
                          {shortDate(a.created_at)}
                          <small>{time(a.created_at)}</small>
                        </td>
                        <td>{a.actor}</td>
                        <td>
                          <span className="audit-action">{a.action.replaceAll('.', ' / ')}</span>
                        </td>
                        <td>
                          <code>{a.target_id.slice(0, 8)}</code>
                        </td>
                        <td className="reason-cell">{a.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!data.audit.length && (
                  <div className="empty">
                    <ShieldCheck />
                    <h3>Your audit trail starts here</h3>
                    <p>Schedule changes, approvals, and corrections are recorded automatically.</p>
                  </div>
                )}
              </div>
            </section>
          )}
          {view === 'settings' && admin && (
            <section className="panel settings-panel">
              <div className="panel-title">
                <div>
                  <h2>Attendance policies</h2>
                  <p>Clear rules for consistent reporting.</p>
                </div>
                <Settings2 size={20} />
              </div>
              <ValidatedForm
                className="form-body"
                onSubmit={(e) => {
                  e.preventDefault();
                  const f = new FormData(e.currentTarget);
                  action('settings.save', {
                    ...Object.fromEntries(f),
                    retention_enabled: f.get('retention_enabled') === 'on',
                  });
                }}
              >
                <Field label="Late arrival grace period (minutes)">
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]+"
                    data-input-rule="integer"
                    data-field-label="Grace period"
                    maxLength={2}
                    name="grace_minutes"
                    min="0"
                    max="60"
                    defaultValue={data.grace_minutes}
                    required
                  />
                </Field>
                <p className="form-note">
                  The grace period affects punctuality only. Absences always require administrator
                  confirmation.
                </p>
                <div className="policy-note">
                  <ShieldCheck />
                  <div>
                    <strong>Explicit absence confirmation</strong>
                    <p>
                      Approved shifts count as present automatically after they start. Admin and
                      Concierge must record absences to override automatic presence.
                    </p>
                  </div>
                </div>
                <div className="policy-note">
                  <FileClock size={20} />
                  <div>
                    <strong>Storage and oldest-schedule cleanup</strong>
                    <p>
                      At 80% of the configured storage budget, each new assignment can permanently
                      remove one oldest eligible completed schedule and its linked attendance.
                      Current, future, recent, and open attendance records are protected. Audit logs
                      remain intact.
                    </p>
                    <p>
                      Download and verify your backups before enabling this policy. Removed schedule
                      dates will no longer be searchable here.
                    </p>
                    <p>
                      {!storage
                        ? 'Loading storage estimate…'
                        : storage.unavailable
                          ? 'Storage estimate unavailable. Check the database connection.'
                          : `${storage.backend}: approximately ${Math.ceil(storage.bytes / 1000000)} MB used of a ${Math.round(storage.budget_bytes / 1000000)} MB budget (${storage.percent}%).`}
                    </p>
                    <p>
                      This database estimate excludes other Neon databases and branches. Check total
                      project usage in Neon before relying on the budget.
                    </p>
                  </div>
                </div>
                <label className="checkbox-label">
                  <input
                    type="checkbox"
                    name="retention_enabled"
                    defaultChecked={data.retention_settings?.enabled || false}
                  />
                  Enable automatic oldest-schedule cleanup at 80% storage usage
                </label>
                <Field label="Minimum history to keep (calendar months)">
                  <input
                    name="retention_months"
                    type="text"
                    inputMode="numeric"
                    data-input-rule="integer"
                    data-field-label="History retention months"
                    pattern="[0-9]+"
                    min="3"
                    max="120"
                    maxLength={3}
                    required
                    defaultValue={data.retention_settings?.months || 3}
                  />
                </Field>
                <button className="primary" disabled={busy}>
                  Save settings
                </button>
              </ValidatedForm>
            </section>
          )}
          {view === 'profile' && employee && (
            <section className="panel settings-panel">
              <div className="panel-title">
                <h2>My profile</h2>
                <ShieldCheck size={20} />
              </div>
              <div className="form-body">
                <div className="profile-header">
                  <Avatar row={myRow} large />
                  <div>
                    <h2>{user.name}</h2>
                    <p>
                      {data.profile.position} · {myRow.department}
                    </p>
                    <small>{data.profile.code}</small>
                  </div>
                </div>
                <div className="info-grid">
                  <div>
                    <small>Work email</small>
                    <strong>{data.profile.email}</strong>
                  </div>
                  <div>
                    <small>Date hired</small>
                    <strong>{shortDate(data.profile.hired_on)}</strong>
                  </div>
                </div>
                <ValidatedForm
                  onSubmit={(e) => {
                    e.preventDefault();
                    action('profile.save', Object.fromEntries(new FormData(e.currentTarget)));
                  }}
                >
                  <Field label="Contact number">
                    <ContactNumberInput defaultValue={data.profile.contact} />
                  </Field>
                  <p className="form-note">
                    Contact your administrator to update your work identity or department.
                  </p>
                  <button className="primary" disabled={busy}>
                    Save contact information
                  </button>
                </ValidatedForm>
              </div>
            </section>
          )}
          <footer className="workspace-footer">
            <span>
              ONYX <strong>STAFFCONNECT</strong>
              <i />
              One System. Every Schedule. Instant Availability.
            </span>
            <span>
              <ShieldCheck size={13} />
              {it
                ? 'IT security workspace'
                : monitor
                  ? 'Read-only workspace'
                  : 'Role-protected workspace'}
              <i />
              Asia/Manila · UTC+8
            </span>
            <Watermark />
          </footer>
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <CircleCheck size={19} />
          {toast}
          <button aria-label="Dismiss notification" onClick={() => setToast('')}>
            <X size={16} />
          </button>
        </div>
      )}
      {modal?.kind === 'accountAvatar' && (
        <Modal title="Change your account icon" onClose={closeModal} busy={busy}>
          {error && (
            <div className="error modal-error" role="alert">
              {error}
            </div>
          )}
          <AccountAvatarEditor
            name={user.name}
            initial={user.avatar}
            busy={busy}
            onCancel={closeModal}
            onSave={(avatar) => action('account.avatar.save', { avatar })}
          />
        </Modal>
      )}
      {modal && modal.kind !== 'accountAvatar' && (
        <Modal
          title={
            modal.kind === 'adminLeave'
              ? modal.row?.id
                ? 'Edit approved leave'
                : 'Assign approved leave'
              : modal.kind === 'inactiveEmployee'
                ? 'Employee is inactive'
                : modal.kind === 'detail'
                  ? `${modal.row.first_name} ${modal.row.last_name}`
                  : modal.kind === 'employee'
                    ? modal.row?.id
                      ? 'Edit employee'
                      : 'Add employee'
                    : modal.kind === 'department'
                      ? modal.row
                        ? 'Edit department'
                        : 'Add department'
                      : modal.kind === 'schedule'
                        ? modal.row?.id
                          ? 'Edit shift'
                          : 'Create schedule'
                        : modal.kind === 'leave'
                          ? 'Request time away'
                          : modal.kind === 'adjust'
                            ? 'Attendance correction'
                            : modal.kind === 'review'
                              ? `${modal.decision === 'approved' ? 'Approve' : 'Reject'} leave request`
                              : modal.kind === 'password'
                                ? 'Change your password'
                                : modal.kind === 'credential'
                                  ? 'Account credentials'
                                  : modal.kind === 'confirm'
                                    ? modal.title
                                    : 'Shift details'
          }
          onClose={() => {
            setModal(null);
            setError('');
          }}
          wide={['employee', 'schedule', 'adminLeave', 'detail', 'adjust'].includes(modal.kind)}
          busy={busy}
        >
          {error && (
            <div className="error modal-error" role="alert">
              {error}
            </div>
          )}
          {modal.kind === 'inactiveEmployee' && (
            <div className="form-body">
              <p>
                {modal.row.first_name} {modal.row.last_name} is{' '}
                {modal.row.deleted_at ? 'deleted' : 'inactive'}. New shifts require an active
                employee.
              </p>
              <p>
                {modal.row.deleted_at
                  ? 'Admin can use Employees → Show deleted employees → Restore. Correct the employee ID to exactly 8 digits before restoring if necessary.'
                  : 'Edit the employee, enter their correct 8-digit ID, and set Employee status to Active. Then click + again to assign a shift.'}
              </p>
              <div className="form-actions">
                <button className="secondary" onClick={closeModal}>
                  Close
                </button>
                {(!modal.row.deleted_at || user.role === 'admin') && (
                  <button
                    className="primary"
                    onClick={() => setModal({ kind: 'employee', row: modal.row })}
                  >
                    Edit employee
                  </button>
                )}
              </div>
            </div>
          )}
          {modal.kind === 'detail' && (
            <div className="form-body">
              <div className="profile-header">
                <Avatar row={modal.row} large />
                <div>
                  <h3>{modal.row.position}</h3>
                  <p>
                    {modal.row.department} · {modal.row.code}
                  </p>
                  <div className="inline-badges">
                    <Badge value={modal.row.status} />
                    <Badge value={modal.row.availability} />
                  </div>
                </div>
              </div>
              {modal.row.shifts.map((s: Row) => (
                <section className="detail-shift" key={s.id}>
                  <div>
                    <h3>{s.name}</h3>
                    <p>{fullDate(s.work_date)}</p>
                  </div>
                  <div className="info-grid">
                    <div>
                      <small>Scheduled duty</small>
                      <strong>
                        {time(s.starts_at)} – {time(s.ends_at)}
                      </strong>
                      <small>Ends {shortDate(s.ends_at)}</small>
                    </div>
                    <div>
                      <small>Attendance source</small>
                      <strong>
                        {s.attendance?.verified_at
                          ? 'Administrator verified'
                          : s.attendance?.time_in
                            ? 'Self-reported'
                            : s.presence_source === 'schedule'
                              ? 'Automatic · approved schedule'
                              : 'Unconfirmed'}
                      </strong>
                    </div>
                    <div>
                      <small>Actual Time In</small>
                      <strong>{time(s.attendance?.time_in)}</strong>
                    </div>
                    <div>
                      <small>Actual Time Out</small>
                      <strong>{time(s.attendance?.time_out)}</strong>
                    </div>
                  </div>
                  <div className="inline-badges">
                    <Badge value={s.status} />
                    {s.punctuality && <span className="muted">{s.punctuality}</span>}
                  </div>
                  {admin && s.type !== 'day_off' && (
                    <button
                      className="secondary"
                      onClick={() => setModal({ kind: 'adjust', row: s })}
                    >
                      <ShieldCheck size={16} />
                      Verify or correct attendance
                    </button>
                  )}
                </section>
              ))}
              {!modal.row.shifts.length && (
                <p className="empty">No published schedule for this date.</p>
              )}
              <p className="form-note">
                <Eye size={15} /> Attendance is self-reported unless an administrator has verified
                it. It does not establish physical location.
              </p>
            </div>
          )}
          {modal.kind === 'employee' && (
            <ValidatedForm
              className="form-body"
              autoComplete="off"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                action('employee.save', {
                  ...Object.fromEntries(f),
                  id: modal.row?.id,
                  active: f.get('active') === 'true',
                });
              }}
            >
              <div className="form-grid">
                <Field label="Employee ID">
                  <input
                    name="code"
                    data-input-rule="employee-id"
                    data-field-label="Employee ID"
                    defaultValue={modal.row?.code}
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]{8}"
                    minLength={8}
                    maxLength={8}
                    required
                    placeholder="8-digit employee ID"
                  />
                </Field>
                <Field label="Date hired">
                  <input
                    name="hired_on"
                    type="date"
                    defaultValue={modal.row?.hired_on || data.today}
                    required
                  />
                </Field>
                <Field label="First name">
                  <input
                    name="first_name"
                    data-input-rule="person-name"
                    data-field-label="First name"
                    defaultValue={modal.row?.first_name}
                    maxLength={80}
                    required
                  />
                </Field>
                <Field label="Last name">
                  <input
                    name="last_name"
                    data-input-rule="person-name"
                    data-field-label="Last name"
                    defaultValue={modal.row?.last_name}
                    maxLength={80}
                    required
                  />
                </Field>
                <Field label="Contact email">
                  <input
                    name="email"
                    type="email"
                    autoComplete="off"
                    defaultValue={modal.row?.email}
                    maxLength={200}
                    required
                  />
                </Field>
                <Field label="Contact number">
                  <ContactNumberInput defaultValue={modal.row?.contact} />
                </Field>
                <Field label="Department">
                  <select
                    name="department_id"
                    defaultValue={modal.row?.department_id || ''}
                    required
                  >
                    <option value="" disabled>
                      Select department
                    </option>
                    {data.departments
                      .filter((d: Row) => d.active)
                      .map((d: Row) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                  </select>
                </Field>
                <Field label="Job position">
                  <input
                    name="position"
                    data-input-rule="letters"
                    data-field-label="Job position"
                    defaultValue={modal.row?.position}
                    maxLength={120}
                    required
                  />
                </Field>
                <Field label="Employee status">
                  <select name="active" defaultValue={modal.row?.active === 0 ? 'false' : 'true'}>
                    <option value="true" disabled={!!modal.row?.deleted_at}>
                      Active
                    </option>
                    <option value="false">Deactivated</option>
                  </select>
                </Field>
              </div>
              <p className="form-note">
                Employees are staff records and do not receive system logins. Deactivation preserves
                attendance and schedules.
              </p>
              <div className="form-actions">
                <button type="button" className="secondary" disabled={busy} onClick={closeModal}>
                  Cancel
                </button>
                <button className="primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Save employee'}
                </button>
              </div>
            </ValidatedForm>
          )}
          {modal.kind === 'department' && (
            <ValidatedForm
              className="form-body"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget);
                action('department.save', {
                  ...Object.fromEntries(f),
                  id: modal.row?.id,
                  active: f.get('active') === 'true',
                });
              }}
            >
              <Field label="Department name">
                <input
                  name="name"
                  data-input-rule="letters"
                  data-field-label="Department name"
                  required
                  maxLength={100}
                  defaultValue={modal.row?.name}
                  placeholder="Department name"
                />
              </Field>
              <Field label="Status">
                <select name="active" defaultValue={modal.row?.active === 0 ? 'false' : 'true'}>
                  <option value="true">Active</option>
                  <option value="false" disabled={!it && modal.row?.active !== 0}>
                    Deactivated
                  </option>
                </select>
              </Field>
              <p className="form-note">Departments with active employees cannot be deactivated.</p>
              <div className="form-actions">
                <button type="button" className="secondary" disabled={busy} onClick={closeModal}>
                  Cancel
                </button>
                <button className="primary" disabled={busy}>
                  Save department
                </button>
              </div>
            </ValidatedForm>
          )}
          {modal.kind === 'schedule' && (
            <ScheduleEditor
              key={modal.row?.id || 'new-schedule'}
              row={modal.row}
              employees={data.employees}
              templates={data.templates}
              date={selected}
              busy={busy}
              onSave={(values) => {
                void action('schedule.save', values);
              }}
              onClose={() => setModal(null)}
              onRemove={removeSchedule}
              onLeave={(row) => setModal({ kind: 'adminLeave', row })}
            />
          )}
          {modal.kind === 'adminLeave' && (
            <AdminLeaveEditor
              key={modal.row?.id || 'new-leave'}
              row={modal.row}
              employees={data.employees}
              types={data.leave_types}
              date={selected}
              busy={busy}
              onSave={(values) => {
                void action('leave.assign', values);
              }}
              onClose={() => setModal(null)}
              onRemove={removeLeave}
            />
          )}
          {modal.kind === 'leave' && (
            <ValidatedForm
              className="form-body"
              onSubmit={(e) => {
                e.preventDefault();
                action('leave.submit', Object.fromEntries(new FormData(e.currentTarget)));
              }}
            >
              <Field label="Leave type">
                <select name="type_id" required>
                  {data.leave_types.map((t: Row) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="form-grid">
                <Field label="Start date">
                  <input
                    type="date"
                    name="starts_on"
                    min={data.today}
                    defaultValue={data.today}
                    required
                  />
                </Field>
                <Field label="End date">
                  <input
                    type="date"
                    name="ends_on"
                    min={data.today}
                    defaultValue={data.today}
                    required
                  />
                </Field>
              </div>
              <Field label="Reason (confidential)">
                <textarea
                  name="reason"
                  maxLength={2000}
                  rows={4}
                  required
                  placeholder="Explain your request for the administrator…"
                />
              </Field>
              <p className="form-note">
                <ShieldCheck size={15} /> Only you and authorized administrators can see your
                reason. Concierge users see approved leave status only.
              </p>
              <div className="form-actions">
                <button type="button" className="secondary" disabled={busy} onClick={closeModal}>
                  Cancel
                </button>
                <button className="primary" disabled={busy}>
                  Submit request
                </button>
              </div>
            </ValidatedForm>
          )}
          {modal.kind === 'review' && (
            <ValidatedForm
              className="form-body"
              onSubmit={(e) => {
                e.preventDefault();
                action('leave.review', {
                  id: modal.row.id,
                  status: modal.decision,
                  ...Object.fromEntries(new FormData(e.currentTarget)),
                });
              }}
            >
              <div className="review-card">
                <strong>
                  {modal.row.employee_name} · {modal.row.type_name}
                </strong>
                <p>
                  {shortDate(modal.row.starts_on)} – {shortDate(modal.row.ends_on)}
                </p>
                <p>{modal.row.reason}</p>
              </div>
              <Field label="Review note">
                <textarea
                  name="review_note"
                  rows={3}
                  maxLength={1000}
                  placeholder="Optional note for the employee"
                />
              </Field>
              <div className="form-actions">
                <button type="button" className="secondary" disabled={busy} onClick={closeModal}>
                  Go back
                </button>
                <button className="primary" disabled={busy}>
                  Confirm {modal.decision === 'approved' ? 'approval' : 'rejection'}
                </button>
              </div>
            </ValidatedForm>
          )}
          {modal.kind === 'adjust' && (
            <ValidatedForm
              className="form-body"
              onSubmit={(e) => {
                e.preventDefault();
                const f = new FormData(e.currentTarget),
                  d = Object.fromEntries(f);
                action('attendance.adjust', {
                  ...d,
                  clear_times: f.get('clear_times') === 'on',
                  schedule_id: modal.row.id,
                  time_in: d.time_in ? new Date(d.time_in + '+08:00').toISOString() : null,
                  time_out: d.time_out ? new Date(d.time_out + '+08:00').toISOString() : null,
                });
              }}
            >
              <div className="review-card">
                <strong>
                  {modal.row.name} · {shortDate(modal.row.work_date)}
                </strong>
                <p>
                  {time(modal.row.starts_at)} – {time(modal.row.ends_at)}
                </p>
              </div>
              <Field label="Attendance decision">
                <select
                  name="confirmation"
                  value={modal.confirmation || 'present'}
                  onChange={(event) => setModal({ ...modal, confirmation: event.target.value })}
                >
                  {(modal.row.attendance_confirmation === 'absent' ||
                    modal.row.attendance?.confirmation === 'absent') && (
                    <option value="automatic">Remove absence / allow shift editing</option>
                  )}
                  <option value="present">Confirm present / correct timestamps</option>
                  <option value="absent">Confirm absent</option>
                  <option value="verify">Verify existing Time In</option>
                </select>
              </Field>
              {modal.confirmation === 'automatic' ? (
                <p className="form-note">
                  Removing this absence restores automatic schedule attendance and unlocks shift
                  editing and deletion. The original absence stays in the audit trail.
                </p>
              ) : (
                <>
                  <div className="form-grid">
                    <Field label="Actual Time In (Philippine time)">
                      <input
                        name="time_in"
                        type="datetime-local"
                        defaultValue={localInput(modal.row.attendance?.time_in)}
                      />
                    </Field>
                    <Field label="Actual Time Out (Philippine time)">
                      <input
                        name="time_out"
                        type="datetime-local"
                        defaultValue={localInput(modal.row.attendance?.time_out)}
                      />
                    </Field>
                  </div>
                  <label className="checkbox-label">
                    <input type="checkbox" name="clear_times" />
                    Clear recorded timestamps when correcting presence or absence.
                  </label>
                </>
              )}
              <Field label="Reason for verification or correction">
                <textarea name="reason" rows={3} maxLength={1000} required />
              </Field>
              <p className="form-note">
                Approved shifts establish automatic duty during shift hours. Confirming absence
                overrides this. Every correction is retained in the audit trail.
              </p>
              <div className="form-actions">
                <button type="button" className="secondary" disabled={busy} onClick={closeModal}>
                  Cancel
                </button>
                <button className="primary" disabled={busy}>
                  {modal.confirmation === 'automatic'
                    ? 'Remove absence'
                    : 'Save attendance correction'}
                </button>
              </div>
            </ValidatedForm>
          )}
          {modal.kind === 'password' && it && (
            <ValidatedForm
              className="form-body"
              onSubmit={(e) => {
                e.preventDefault();
                auth('password', Object.fromEntries(new FormData(e.currentTarget)));
              }}
            >
              <Field label="Current or temporary password">
                <PasswordInput
                  visibilityLabel="Current or temporary password"
                  name="current_password"
                  autoComplete="current-password"
                  required
                  maxLength={256}
                />
              </Field>
              <Field label="New password">
                <PasswordInput
                  visibilityLabel="New password"
                  name="password"
                  autoComplete="new-password"
                  required
                  maxLength={256}
                />
              </Field>
              <p className="form-note">Existing sessions on other devices will be revoked.</p>
              <div className="form-actions">
                <button type="button" className="secondary" disabled={busy} onClick={closeModal}>
                  Cancel
                </button>
                <button className="primary" disabled={busy}>
                  Update password
                </button>
              </div>
            </ValidatedForm>
          )}
          {modal.kind === 'credential' && (
            <div className="form-body">
              <p>
                Share this temporary password securely with the account holder. It is shown only in
                this response.
              </p>
              <code className="password-value">{modal.password}</code>
              <p className="form-note">
                Only IT can change this password. Share it securely with the account holder.
              </p>
              <button className="primary" disabled={busy} onClick={closeModal}>
                Done
              </button>
            </div>
          )}
          {modal.kind === 'confirm' && (
            <div className="form-body">
              <p>{modal.description}</p>
              <div className="form-actions">
                <button className="secondary" disabled={busy} onClick={closeModal}>
                  Go back
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => action(modal.action, modal.payload)}
                >
                  Confirm
                </button>
              </div>
            </div>
          )}
          {modal.kind === 'shiftDetail' && (
            <div className="form-body">
              <h3>{modal.row.name}</h3>
              <p>{fullDate(modal.row.work_date)}</p>
              <div className="info-grid">
                <div>
                  <small>Starts</small>
                  <strong>{time(modal.row.starts_at)}</strong>
                </div>
                <div>
                  <small>Ends</small>
                  <strong>
                    {time(modal.row.ends_at)} · {shortDate(modal.row.ends_at)}
                  </strong>
                </div>
                <div>
                  <small>Break</small>
                  <strong>{modal.row.break_minutes} minutes</strong>
                </div>
                <div>
                  <small>Status</small>
                  <Badge value={modal.row.state} />
                </div>
              </div>
              {modal.row.remarks && <p>{modal.row.remarks}</p>}
            </div>
          )}
        </Modal>
      )}
    </div>
  );
}
