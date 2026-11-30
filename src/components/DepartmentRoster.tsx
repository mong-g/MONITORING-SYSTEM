'use client';
import ValidatedForm from './ValidatedForm';
import Watermark from './Watermark';
import Modal from './Modal';
import { fetchWithTimeout } from '@/lib/client-api';
import type { CoverageIssue } from '@/lib/schedule-coverage';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  ChevronLeft,
  ChevronRight,
  GripVertical,
  LockKeyhole,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { shiftBounds, type Row } from '@/lib/domain';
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
  sortRosterEmployees,
  moveRosterEmployee,
} from '@/lib/roster';

type Props = {
  readOnly?: boolean;
  data: Row;
  start: string;
  onStartChange: (date: string) => void;
  onEdit: (row: Row) => void;
  onInactiveEmployee: (row: Row) => void;
  onRemove: (row: Row) => void;
  onAbsent: (row: Row) => void;
  onLeave: (row: Row) => void;
  onSaveSettings: (values: Row) => Promise<boolean | undefined>;
  onReorder: (values: Row) => Promise<boolean | undefined>;
  busy: boolean;
};

export default function DepartmentRoster({
  data,
  readOnly = false,
  start,
  onStartChange,
  onEdit,
  onInactiveEmployee,
  onRemove,
  onAbsent,
  onLeave,
  onSaveSettings,
  onReorder,
  busy,
}: Props) {
  const [departmentId, setDepartmentId] = useState<string>(
    () =>
      data.departments.find((d: Row) => d.name === 'IT' && d.active)?.id ||
      data.departments.find((d: Row) => d.active)?.id ||
      '',
  );
  const [search, setSearch] = useState(''),
    [editHeading, setEditHeading] = useState(false);
  const [checkingPrint, setCheckingPrint] = useState(false);
  const [printError, setPrintError] = useState<{
    department: string;
    issues: CoverageIssue[];
    message?: string;
  } | null>(null);
  const printRequest = useRef(0);
  const [localOrder, setLocalOrder] = useState<string[] | null>(null);
  const [draggedId, setDraggedId] = useState('');
  const [dropId, setDropId] = useState('');
  const [orderSaving, setOrderSaving] = useState(false);
  const [orderMessage, setOrderMessage] = useState('');
  const reorderPending = useRef(false);
  const keyboardFocus = useRef<string | null>(null);
  useEffect(() => {
    if (busy || orderSaving || !keyboardFocus.current) return;
    const handle = document.querySelector<HTMLButtonElement>(
      `[data-roster-employee="${CSS.escape(keyboardFocus.current)}"] .roster-row-handle`,
    );
    if (handle && !handle.disabled) {
      handle.focus();
      keyboardFocus.current = null;
    }
  }, [busy, orderSaving, data.roster_order]);
  const pointerDrag = useRef<{
    id: string;
    over: string;
    x: number;
    y: number;
    moved: boolean;
  } | null>(null);
  useEffect(() => {
    pointerDrag.current = null;
    keyboardFocus.current = null;
    setDraggedId('');
    setDropId('');
    setLocalOrder(null);
    setOrderMessage('');
  }, [departmentId, start, search]);
  useEffect(() => {
    if (!data.departments.some((d: Row) => d.id === departmentId))
      setDepartmentId(data.departments.find((d: Row) => d.active)?.id || '');
  }, [data.departments, departmentId]);
  const period = useMemo(() => companyCutoff(start), [start]);
  const { start: cutoffStart, end, days } = period;
  useEffect(() => {
    printRequest.current++;
    setPrintError(null);
    setCheckingPrint(false);
    return () => {
      printRequest.current++;
    };
  }, [departmentId, cutoffStart, search]);
  const dates = useMemo(() => rosterDates(cutoffStart, days), [cutoffStart, days]);
  useEffect(() => {
    if (start !== cutoffStart) onStartChange(cutoffStart);
  }, [start, cutoffStart, onStartChange]);
  const department = data.departments.find((d: Row) => d.id === departmentId);
  const hasActiveEmployees = (data.employees || data.rows).some(
    (employee: Row) => employee.department_id === departmentId && !!employee.active,
  );
  const settings = data.roster_settings?.find((s: Row) => s.department_id === departmentId);
  const leaves = data.roster_leaves || data.leaves || [];
  const employees = sortRosterEmployees(
    localOrder
      ? { ...data, roster_order: { ...data.roster_order, [departmentId]: localOrder } }
      : data,
    departmentId,
    (data.employees || data.rows).filter(
      (e: Row) =>
        e.department_id === departmentId &&
        (e.active ||
          data.schedules.some(
            (s: Row) =>
              s.employee_id === e.id &&
              s.work_date >= cutoffStart &&
              s.work_date <= end &&
              s.state !== 'cancelled',
          )) &&
        `${e.first_name} ${e.last_name} ${e.code} ${e.position}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    ),
  );
  const assigned = new Map<string, Row[]>();
  for (const s of data.schedules) {
    if (s.state === 'cancelled') continue;
    const key = s.employee_id + ':' + s.work_date;
    assigned.set(key, [...(assigned.get(key) || []), s]);
  }
  const loading = data.selected !== cutoffStart;
  const canReorder =
    !readOnly && !loading && !busy && !checkingPrint && !orderSaving && employees.length > 1;
  function cancelDrag() {
    pointerDrag.current = null;
    setDraggedId('');
    setDropId('');
  }
  async function reorder(from: string, to: string) {
    if (!canReorder || reorderPending.current || from === to) return;
    const next = moveRosterEmployee(
      employees.map((e) => e.id),
      from,
      to,
    );
    reorderPending.current = true;
    setOrderSaving(true);
    setLocalOrder(next);
    setOrderMessage('Saving employee row order.');
    try {
      const saved = await onReorder({
        department_id: departmentId,
        employee_ids: next,
        previous_order: data.roster_order?.[departmentId] || [],
      });
      setOrderMessage(
        saved
          ? 'Employee row order saved.'
          : 'Could not save employee order. The previous order has been restored.',
      );
    } finally {
      setLocalOrder(null);
      setOrderSaving(false);
      reorderPending.current = false;
    }
  }
  async function openPrintPreview() {
    if (checkingPrint || loading || busy || !department) return;
    const requestId = ++printRequest.current;
    const selectedDepartment = department.name;
    const query = new URLSearchParams({ department: departmentId, date: cutoffStart });
    if (search) query.set('search', search);
    setCheckingPrint(true);
    setPrintError(null);
    try {
      const response = await fetchWithTimeout(`/print/schedule?${query}&format=check`, {
        cache: 'no-store',
      });
      const result = await response.json();
      if (requestId !== printRequest.current) return;
      if (response.status === 409 && Array.isArray(result.issues) && result.issues.length) {
        setPrintError({ department: selectedDepartment, issues: result.issues });
        return;
      }
      if (!response.ok || result.ok !== true) throw new Error('Coverage check failed');
      // Open only after validation succeeds. Fall back to the isolated page if popups are blocked.
      const preview = window.open(`/print/schedule?${query}`, '_blank');
      if (preview) preview.opener = null;
      else window.location.assign(`/print/schedule?${query}`);
    } catch {
      if (requestId === printRequest.current)
        setPrintError({
          department: selectedDepartment,
          issues: [],
          message:
            'Could not verify shift coverage. Check your connection or sign in again, then retry.',
        });
    } finally {
      if (requestId === printRequest.current) setCheckingPrint(false);
    }
  }
  function addShift(e: Row, date: string) {
    const preset = ROSTER_PRESETS[0];
    onEdit({
      employee_id: e.id,
      work_date: date,
      name: preset.name,
      ...shiftBounds(date, preset.start, preset.end),
      break_minutes: preset.break_minutes,
      type: 'work',
      state: 'published',
    });
  }
  return (
    <div className="department-roster">
      <div className="roster-controls">
        <label>
          Department
          <select
            value={departmentId}
            onChange={(e) => {
              setDepartmentId(e.target.value);
              setSearch('');
              setEditHeading(false);
            }}
            aria-label="Roster department"
          >
            {data.departments.map((d: Row) => (
              <option key={d.id} value={d.id}>
                {d.name}
                {d.active ? '' : ' (inactive)'}
              </option>
            ))}
          </select>
        </label>
        <label>
          Company cutoff
          <select
            aria-label="Company cutoff"
            value={period.kind}
            onChange={(e) =>
              onStartChange(cutoffStart.slice(0, 7) + (e.target.value === '26-10' ? '-26' : '-11'))
            }
          >
            <option value="26-10">26th – 10th (next month)</option>
            <option value="11-25">11th – 25th</option>
          </select>
        </label>
        <label>
          Starting month
          <input
            type="month"
            aria-label="Cutoff starting month"
            value={cutoffStart.slice(0, 7)}
            onChange={(e) => {
              if (e.target.value)
                onStartChange(e.target.value + (period.kind === '26-10' ? '-26' : '-11'));
            }}
          />
        </label>
        <label>
          Cutoff start
          <input type="date" value={cutoffStart} aria-label="Roster start date" readOnly />
        </label>
        <label>
          Cutoff end
          <input type="date" value={end} aria-label="Roster end date" readOnly />
        </label>
        <div className="roster-range-buttons">
          <button
            className="icon-button"
            aria-label="Previous roster period"
            onClick={() => onStartChange(adjacentCutoff(cutoffStart, -1).start)}
          >
            <ChevronLeft size={17} />
          </button>
          <button
            className="subtle-button"
            onClick={() => {
              onStartChange(companyCutoff(data.today).start);
            }}
          >
            Current cutoff
          </button>
          <button
            className="icon-button"
            aria-label="Next roster period"
            onClick={() => onStartChange(adjacentCutoff(cutoffStart, 1).start)}
          >
            <ChevronRight size={17} />
          </button>
        </div>
        {!readOnly && (
          <button
            className="secondary"
            onClick={() => setEditHeading(!editHeading)}
            disabled={!department}
          >
            <Pencil size={15} />
            Edit heading & notes
          </button>
        )}
        <button
          className="secondary"
          onClick={() => void openPrintPreview()}
          disabled={loading || busy || checkingPrint || orderSaving || !department}
          aria-busy={checkingPrint}
        >
          <Printer size={16} />
          {checkingPrint ? 'Checking shifts…' : 'Print schedule'}
        </button>
      </div>
      {printError && (
        <Modal title="Cannot print or save this schedule" onClose={() => setPrintError(null)} wide>
          <div className="form-body">
            <p role="alert">
              {printError.message ||
                `${printError.department} has missing shift coverage on ${printError.issues.length} ${printError.issues.length === 1 ? 'date' : 'dates'}. Complete these assignments before opening print preview or saving a PDF.`}
            </p>
            {!!printError.issues.length && (
              <>
                <ul className="roster-coverage-list">
                  {printError.issues.map((issue) => (
                    <li key={issue.date}>
                      <strong>
                        {new Intl.DateTimeFormat('en-PH', {
                          timeZone: 'Asia/Manila',
                          weekday: 'short',
                          month: 'short',
                          day: 'numeric',
                          year: 'numeric',
                        }).format(new Date(issue.date + 'T12:00:00+08:00'))}
                      </strong>
                      <span>
                        Missing:{' '}
                        {issue.missing
                          .map(
                            (s) =>
                              `${s.label} (${s.start.replace(':', '')}H–${s.end.replace(':', '')}H)`,
                          )
                          .join('; ')}
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="form-note">
                  OFF, approved leave, confirmed absences, and unpublished assignments do not count.
                  Office and custom assignments do not replace a missing standard shift.
                </p>
              </>
            )}
            <div className="form-actions">
              <button className="primary" onClick={() => setPrintError(null)}>
                Back to schedule
              </button>
            </div>
          </div>
        </Modal>
      )}
      {!readOnly && editHeading && department && (
        <ValidatedForm
          className="roster-heading-form"
          key={departmentId + ':' + (settings?.updated_at || 'new')}
          onSubmit={async (e) => {
            e.preventDefault();
            const values = Object.fromEntries(new FormData(e.currentTarget));
            if (await onSaveSettings({ ...values, department_id: departmentId }))
              setEditHeading(false);
          }}
        >
          <label>
            Schedule heading
            <input
              name="title"
              maxLength={160}
              defaultValue={settings?.title || ''}
              placeholder={`ONYX CASINO ${department.name} DEPARTMENT WORKING SCHEDULE`}
            />
          </label>
          <label>
            Copy label
            <input
              name="copy_label"
              maxLength={80}
              defaultValue={settings?.copy_label ?? 'ONYX CASINO COPY'}
            />
          </label>
          <label className="roster-notes-field">
            Department schedule notes
            <textarea
              name="notes"
              maxLength={2000}
              rows={2}
              defaultValue={settings?.notes || ''}
              placeholder="Important instructions or changes for this department"
            />
          </label>
          <div className="button-row">
            <button className="primary" disabled={busy}>
              Save heading & notes
            </button>
            <button className="secondary" type="button" onClick={() => setEditHeading(false)}>
              Cancel
            </button>
          </div>
        </ValidatedForm>
      )}
      <div className="roster-instructions">
        <div>
          <Building2 size={16} />
          <span>
            <strong>{department?.name || 'Select a department'}</strong> · {employees.length}{' '}
            employees · {days} days · {period.kind === '26-10' ? '26th–10th' : '11th–25th'} cutoff
          </span>
        </div>
        <span>
          {loading
            ? 'Loading selected dates…'
            : readOnly
              ? 'View published shifts. Dates use Philippine time.'
              : orderSaving
                ? 'Saving employee order…'
                : 'Drag an employee name to reorder. Click a shift or empty cell to edit.'}
        </span>
      </div>
      <span className="sr-only" role="status" aria-live="polite">
        {orderMessage}
      </span>
      <div className="roster-search-row">
        <div className="search-field">
          <Search size={17} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search roster employees"
            placeholder="Search employee name, ID, or position…"
          />
          {search && (
            <button aria-label="Clear roster search" onClick={() => setSearch('')}>
              <X size={15} />
            </button>
          )}
        </div>
      </div>
      {!readOnly && !hasActiveEmployees && (
        <p className="roster-state-notice" role="status">
          No active employees in {department?.name || 'this department'}. Add a real employee in
          Employees and set their employee status to Active to create shifts. Inactive employees’
          past schedules are shown for history only.
        </p>
      )}
      <div
        className="roster-scroll"
        tabIndex={0}
        role="region"
        aria-label={`${department?.name || 'Department'} working schedule, full cutoff`}
      >
        <div className="department-roster-sheet">
          <table className="roster-table">
            <caption className="sr-only">
              {department?.name} working schedule. {cutoffStart} through {end}.{' '}
              {readOnly
                ? 'Published schedules, view only.'
                : 'Select a cell to edit its assignment.'}
            </caption>
            <colgroup>
              <col className="roster-number-col" />
              <col className="roster-name-col" />
              {dates.map((date) => (
                <col className="roster-date-col" key={date} />
              ))}
            </colgroup>
            <thead>
              <tr className="roster-title-row">
                <th colSpan={dates.length + 2}>
                  <div>
                    <h2>
                      {settings?.title ||
                        `ONYX CASINO ${department?.name || ''} DEPARTMENT WORKING SCHEDULE`}
                    </h2>
                    <span>{settings?.copy_label ?? 'ONYX CASINO COPY'}</span>
                  </div>
                </th>
              </tr>
              <tr className="roster-period-row">
                <th colSpan={dates.length + 2}>
                  <span className="roster-period-label">
                    {rosterPeriod(dates)}
                    <small className="roster-cutoff-label">CUTOFF: {cutoffLabel(period)}</small>
                  </span>
                </th>
              </tr>
              <tr className="roster-date-row">
                <th colSpan={2} className="roster-department-heading">
                  {department?.name}
                </th>
                {dates.map((date) => (
                  <th
                    key={date}
                    scope="col"
                    title={date}
                    className={date === data.today ? 'roster-today' : ''}
                  >
                    {Number(date.slice(-2))}
                  </th>
                ))}
              </tr>
              <tr className="roster-weekday-row">
                <th scope="col" className="roster-sticky-number">
                  NO.
                </th>
                <th scope="col" className="roster-sticky-name">
                  NAME / POSITION
                </th>
                {dates.map((date) => (
                  <th key={date} scope="col" className={date === data.today ? 'roster-today' : ''}>
                    {new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'short' })
                      .format(new Date(date + 'T12:00:00+08:00'))
                      .toUpperCase()}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {employees.map((e: Row, index: number) => (
                <tr
                  key={e.id}
                  data-roster-employee={e.id}
                  className={`${draggedId === e.id ? 'roster-row-dragging' : ''} ${dropId === e.id && draggedId !== e.id ? 'roster-row-drop' : ''}`}
                >
                  <td className="roster-sticky-number">{index + 1}</td>
                  <th scope="row" className="roster-sticky-name">
                    {readOnly ? (
                      <strong>
                        {e.first_name} {e.last_name}
                      </strong>
                    ) : (
                      <button
                        type="button"
                        className="roster-row-handle"
                        disabled={!canReorder}
                        aria-label={`Move ${e.first_name} ${e.last_name}`}
                        title="Drag to reorder. Use Arrow Up or Arrow Down on the keyboard."
                        onPointerDown={(event) => {
                          if (!canReorder || event.button !== 0) return;
                          event.currentTarget.setPointerCapture(event.pointerId);
                          pointerDrag.current = {
                            id: e.id,
                            over: e.id,
                            x: event.clientX,
                            y: event.clientY,
                            moved: false,
                          };
                          setDraggedId(e.id);
                          setDropId(e.id);
                        }}
                        onPointerMove={(event) => {
                          const drag = pointerDrag.current;
                          if (!drag || drag.id !== e.id) return;
                          if (
                            Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 6 &&
                            !drag.moved
                          )
                            return;
                          drag.moved = true;
                          const target = document
                            .elementFromPoint(event.clientX, event.clientY)
                            ?.closest('[data-roster-employee]')
                            ?.getAttribute('data-roster-employee');
                          if (target && employees.some((employee) => employee.id === target)) {
                            drag.over = target;
                            setDropId(target);
                          }
                          const scroll = event.currentTarget.closest('.roster-scroll');
                          if (scroll) {
                            const bounds = scroll.getBoundingClientRect();
                            if (event.clientY < bounds.top + 65) scroll.scrollBy(0, -20);
                            else if (event.clientY > bounds.bottom - 55) scroll.scrollBy(0, 20);
                          }
                          if (event.clientY < 90) window.scrollBy(0, -20);
                          else if (event.clientY > window.innerHeight - 70) window.scrollBy(0, 20);
                        }}
                        onPointerUp={(event) => {
                          const drag = pointerDrag.current;
                          if (event.currentTarget.hasPointerCapture(event.pointerId))
                            event.currentTarget.releasePointerCapture(event.pointerId);
                          cancelDrag();
                          if (drag?.moved) void reorder(drag.id, drag.over);
                        }}
                        onPointerCancel={cancelDrag}
                        onLostPointerCapture={cancelDrag}
                        onKeyDown={async (event) => {
                          if (event.key === 'Escape') {
                            cancelDrag();
                            return;
                          }
                          if (!['ArrowUp', 'ArrowDown'].includes(event.key) || !canReorder) return;
                          event.preventDefault();
                          const destination = employees[index + (event.key === 'ArrowUp' ? -1 : 1)];
                          if (!destination) return;
                          keyboardFocus.current = e.id;
                          await reorder(e.id, destination.id);
                        }}
                      >
                        <GripVertical size={15} aria-hidden="true" />
                        <strong>
                          {e.first_name} {e.last_name}
                        </strong>
                      </button>
                    )}
                    <span>{e.position}</span>
                    <small>
                      {e.code}
                      {e.active ? '' : ' · Inactive — history only'}
                    </small>
                  </th>
                  {dates.map((date) => {
                    const shifts = assigned.get(e.id + ':' + date) || [];
                    const leave = leaves.find(
                      (l: Row) =>
                        l.employee_id === e.id &&
                        l.status === 'approved' &&
                        l.starts_on <= date &&
                        l.ends_on >= date,
                    );
                    return (
                      <td
                        key={date}
                        className="roster-assignment"
                        data-print-color={
                          leave
                            ? 'leave'
                            : shifts.length
                              ? rosterColor(shifts[shifts.length - 1])
                              : undefined
                        }
                      >
                        <time
                          dateTime={date}
                          className={`roster-cell-date${date === data.today ? ' roster-today' : ''}`}
                        >
                          {new Intl.DateTimeFormat('en-PH', {
                            timeZone: 'Asia/Manila',
                            weekday: 'short',
                            month: 'short',
                            day: 'numeric',
                          }).format(new Date(date + 'T12:00:00+08:00'))}
                        </time>
                        <div className="roster-cell-stack">
                          {shifts.map((s) => (
                            <button
                              key={s.id}
                              className={`roster-shift ${rosterColor(s)} ${s.state === 'draft' ? 'roster-draft' : ''} ${rosterLeaveConflict(s, leaves) ? 'roster-conflict' : ''}`}
                              data-print-note={s.state === 'draft' ? 'DRAFT' : ''}
                              disabled={loading || busy}
                              aria-label={`${readOnly ? 'View' : s.attendance_confirmation === 'absent' ? 'Correct absent' : s.attendance_locked ? 'View recorded' : 'Edit'} schedule for ${e.first_name} ${e.last_name} on ${date}: ${rosterLabel(s)}${s.state === 'draft' ? ', draft' : ''}`}
                              onClick={() =>
                                !readOnly && s.attendance_confirmation === 'absent'
                                  ? onAbsent(s)
                                  : onEdit(s)
                              }
                              title={
                                readOnly
                                  ? 'View published schedule'
                                  : s.attendance_confirmation === 'absent'
                                    ? 'Remove the absence to edit or delete this shift, or correct its attendance.'
                                    : s.attendance_locked
                                      ? 'Attendance has been recorded. View the original shift.'
                                      : `Click to edit or delete: ${s.name}${s.remarks ? ' · ' + s.remarks : ''}`
                              }
                            >
                              <span>{rosterLabel(s)}</span>
                              <small>
                                {readOnly ? (
                                  'PUBLISHED'
                                ) : s.attendance_confirmation === 'absent' ? (
                                  'Remove absence to edit'
                                ) : s.attendance_locked ? (
                                  <>
                                    <LockKeyhole size={11} />
                                    Recorded
                                  </>
                                ) : s.state === 'draft' ? (
                                  'DRAFT'
                                ) : (
                                  <>
                                    <Pencil size={11} />
                                    Edit shift
                                  </>
                                )}
                              </small>
                              {rosterLeaveConflict(s, leaves) && (
                                <small className="roster-conflict-label">Leave conflict</small>
                              )}
                            </button>
                          ))}
                          {!readOnly &&
                            !!shifts.length &&
                            shifts.some(
                              (s) =>
                                !s.attendance_locked ||
                                (!leave &&
                                  s.state === 'published' &&
                                  s.type !== 'day_off' &&
                                  s.attendance_confirmation !== 'absent'),
                            ) &&
                            !!e.active && (
                              <div className="roster-assignment-actions">
                                {shifts
                                  .filter(
                                    (s) =>
                                      !s.attendance_locked ||
                                      (!leave &&
                                        s.state === 'published' &&
                                        s.type !== 'day_off' &&
                                        s.attendance_confirmation !== 'absent'),
                                  )
                                  .map((s) => (
                                    <div className="roster-assignment-action-group" key={s.id}>
                                      {!leave &&
                                        s.state === 'published' &&
                                        s.type !== 'day_off' &&
                                        s.attendance_confirmation !== 'absent' && (
                                          <button
                                            disabled={loading || busy}
                                            aria-label={`Mark absent for ${e.first_name} ${e.last_name} on ${date}`}
                                            onClick={() => onAbsent(s)}
                                          >
                                            Mark absent
                                          </button>
                                        )}
                                      {!s.attendance_locked && (
                                        <button
                                          disabled={loading || busy}
                                          aria-label={`Delete schedule for ${e.first_name} ${e.last_name} on ${date}: ${rosterLabel(s)}`}
                                          title={`Delete ${rosterLabel(s)}`}
                                          onClick={() => onRemove(s)}
                                        >
                                          <Trash2 size={12} />
                                          Delete
                                        </button>
                                      )}
                                    </div>
                                  ))}
                              </div>
                            )}
                          {leave && (
                            <button
                              className="roster-shift leave"
                              disabled={readOnly || loading || busy}
                              aria-label={`${readOnly ? 'View' : 'Edit'} leave for ${e.first_name} ${e.last_name} on ${date}`}
                              onClick={() => onLeave(leave)}
                            >
                              LEAVE{shifts.length > 0 && <small>Review conflict</small>}
                            </button>
                          )}
                          {!shifts.length && !leave && !readOnly ? (
                            <button
                              className="roster-empty-cell"
                              disabled={loading || busy}
                              title={
                                e.active
                                  ? 'Create a shift for this employee and date'
                                  : 'Activate or restore this employee before assigning a shift'
                              }
                              aria-label={`${e.active ? 'Assign shift' : 'Manage inactive employee'} for ${e.first_name} ${e.last_name} on ${date}`}
                              onClick={() => (e.active ? addShift(e, date) : onInactiveEmployee(e))}
                            >
                              <Plus size={15} />
                            </button>
                          ) : (
                            !readOnly &&
                            !!shifts.length &&
                            !leave &&
                            !!e.active &&
                            !shifts.some((s) => s.type === 'day_off') && (
                              <button
                                className="roster-add-another"
                                disabled={loading || busy}
                                aria-label={`Add another shift for ${e.first_name} ${e.last_name} on ${date}`}
                                onClick={() => addShift(e, date)}
                              >
                                <Plus size={11} />
                              </button>
                            )
                          )}
                        </div>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
          {!employees.length && (
            <div className="roster-no-employees">
              <Building2 size={26} />
              <h3>{search ? 'No matching employees' : 'No employees in this department yet'}</h3>
              <p>
                {search
                  ? 'Try a different search.'
                  : readOnly
                    ? 'No employees have been added to this department yet.'
                    : 'Add employee names in Employees to begin building this department’s schedule.'}
              </p>
            </div>
          )}
          {settings?.notes && (
            <div className="roster-sheet-notes">
              <strong>NOTES</strong>
              <p>{settings.notes}</p>
            </div>
          )}
          <div className="roster-legend">
            {ROSTER_PRESETS.map((p) => (
              <span key={p.color}>
                <i className={p.color} />
                {p.label}
              </span>
            ))}
            <span>
              <i className="roster-on-leave" />
              LEAVE (approved)
            </span>
            <span>
              <i className="absent" />
              ABSENT (confirmed)
            </span>
            {!readOnly && (
              <span>
                <i className="roster-draft-key" />
                Draft
              </span>
            )}
          </div>
          <Watermark printOnly />
        </div>
      </div>
      <p className="roster-footnote">
        Shift colors follow the start time. Custom times are displayed in each cell.{' '}
        {readOnly
          ? 'Published schedules are displayed with view-only access.'
          : 'Drafts are visible only to Admin and Concierge. Recorded attendance locks the original shift.'}
      </p>
    </div>
  );
}
