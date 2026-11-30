'use client';
import ValidatedForm from './ValidatedForm';
import { useState } from 'react';
import { Moon, Trash2 } from 'lucide-react';
import { ROSTER_PRESETS, rosterTime } from '@/lib/roster';
import type { Row } from '@/lib/domain';

function clock(value?: string, fallback = '06:00') {
  if (!value) return fallback;
  const h = rosterTime(value);
  return h.slice(0, 2) + ':' + h.slice(2, 4);
}
export default function ScheduleEditor({
  row,
  employees,
  templates,
  date,
  busy,
  onSave,
  onClose,
  onRemove,
  onLeave,
}: {
  row?: Row;
  employees: Row[];
  templates: Row[];
  date: string;
  busy: boolean;
  onSave: (values: Row) => void;
  onClose: () => void;
  onRemove: (row: Row) => void;
  onLeave: (row: Row) => void;
}) {
  const [draft, setDraft] = useState(() => ({
    employee_id: row?.employee_id || '',
    work_date: row?.work_date || date,
    name: row?.name || 'Morning Shift',
    start_time: clock(row?.starts_at),
    end_time: clock(row?.ends_at, '15:00'),
    break_minutes: String(row?.break_minutes ?? 60),
    type: row?.type || 'work',
    remarks: row?.remarks || '',
    acknowledge_leave: false,
  }));
  const [template, setTemplate] = useState(() =>
    row?.type === 'day_off'
      ? 'off'
      : templates.find(
          (t) =>
            t.name === (row?.name || 'Morning Shift') &&
            t.start_time === clock(row?.starts_at) &&
            t.end_time === clock(row?.ends_at, '15:00'),
        )?.id || '',
  );
  const set = (key: string, value: string | boolean) => setDraft((d) => ({ ...d, [key]: value }));
  const setCustomTime = (key: 'start_time' | 'end_time', value: string) => {
    setTemplate('');
    set(key, value);
  };
  return (
    <ValidatedForm
      className="form-body"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({
          ...draft,
          ...Object.fromEntries(new FormData(e.currentTarget)),
          id: row?.id,
          state: 'published',
        });
      }}
    >
      <div className="roster-presets" role="group" aria-label="Quick shift assignment">
        {ROSTER_PRESETS.map((p) => (
          <button
            key={p.color}
            type="button"
            className={`roster-shift ${p.color}`}
            disabled={busy}
            onClick={() => {
              setTemplate(
                p.type === 'day_off'
                  ? 'off'
                  : templates.find(
                      (t) => t.name === p.name && t.start_time === p.start && t.end_time === p.end,
                    )?.id || '',
              );
              setDraft((d) => ({
                ...d,
                name: p.name,
                start_time: p.start,
                end_time: p.end,
                type: p.type,
                break_minutes: String(p.break_minutes),
              }));
            }}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          className="roster-shift leave"
          disabled={busy || !draft.employee_id}
          title={
            !draft.employee_id
              ? 'Select an employee first.'
              : 'Assign approved leave for this employee.'
          }
          onClick={() =>
            onLeave({
              employee_id: draft.employee_id,
              starts_on: draft.work_date,
              ends_on: draft.work_date,
            })
          }
        >
          LEAVE
        </button>
      </div>
      <div className="form-grid">
        <label>
          Employee
          <select
            name="employee_id"
            value={draft.employee_id}
            onChange={(e) => set('employee_id', e.target.value)}
            required
          >
            <option value="" disabled>
              Select employee
            </option>
            {employees
              .filter((e) => e.active || e.id === row?.employee_id)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.first_name} {e.last_name} · {e.code}
                </option>
              ))}
          </select>
        </label>
        <label>
          Work date
          <input
            name="work_date"
            type="date"
            value={draft.work_date}
            onChange={(e) => set('work_date', e.target.value)}
            required
          />
        </label>
        <label>
          Shift template
          <select
            value={template}
            onChange={(e) => {
              const selected = e.target.value;
              setTemplate(selected);
              if (selected === '') {
                setDraft((d) => ({
                  ...d,
                  name: 'Custom Shift',
                  type: d.type === 'day_off' ? 'work' : d.type,
                  ...(d.type === 'day_off'
                    ? { start_time: '06:00', end_time: '15:00', break_minutes: '60' }
                    : {}),
                }));
                return;
              }
              if (selected === 'off') {
                setDraft((d) => ({
                  ...d,
                  name: 'Day Off',
                  type: 'day_off',
                  start_time: '00:00',
                  end_time: '00:00',
                  break_minutes: '0',
                }));
                return;
              }
              const t = templates.find((t) => t.id === selected);
              if (t)
                setDraft((d) => ({
                  ...d,
                  name: t.name,
                  start_time: t.start_time,
                  end_time: t.end_time,
                  break_minutes: String(t.break_minutes),
                  type: 'work',
                }));
            }}
          >
            <option value="">Custom Shift</option>
            <option value="off">OFF</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} · {t.start_time} – {t.end_time}
              </option>
            ))}
          </select>
        </label>
        <label>
          Shift name
          <input
            name="name"
            value={draft.name}
            onChange={(e) => set('name', e.target.value)}
            required
            maxLength={100}
          />
        </label>
        <label>
          Start time
          <input
            name="start_time"
            type="time"
            value={draft.start_time}
            onInput={(e) => setCustomTime('start_time', e.currentTarget.value)}
            onChange={(e) => setCustomTime('start_time', e.target.value)}
            disabled={draft.type === 'day_off'}
            required={draft.type !== 'day_off'}
          />
        </label>
        <label>
          End time
          <input
            name="end_time"
            type="time"
            value={draft.end_time}
            onInput={(e) => setCustomTime('end_time', e.currentTarget.value)}
            onChange={(e) => setCustomTime('end_time', e.target.value)}
            disabled={draft.type === 'day_off'}
            required={draft.type !== 'day_off'}
          />
        </label>
        <label>
          Schedule type
          <select
            name="type"
            value={draft.type}
            onChange={(e) => {
              const type = e.target.value;
              if (type === 'day_off') setTemplate('off');
              else if (draft.type === 'day_off') setTemplate('');
              setDraft((d) => ({
                ...d,
                type,
                ...(type === 'day_off'
                  ? { name: 'Day Off', break_minutes: '0' }
                  : d.type === 'day_off'
                    ? {
                        name: 'Custom Shift',
                        start_time: '06:00',
                        end_time: '15:00',
                        break_minutes: '60',
                      }
                    : {}),
              }));
            }}
          >
            <option value="work">Work duty</option>
            <option value="holiday">Holiday duty</option>
            <option value="day_off">Day off</option>
          </select>
        </label>
        <label>
          Break duration (minutes)
          <input
            name="break_minutes"
            type="text"
            inputMode="numeric"
            pattern="[0-9]+"
            data-input-rule="integer"
            data-field-label="Break duration"
            maxLength={4}
            min={0}
            max={1439}
            value={draft.break_minutes}
            onChange={(e) => set('break_minutes', e.target.value)}
            disabled={draft.type === 'day_off'}
            required
          />
        </label>
      </div>
      <label>
        Remarks
        <textarea
          name="remarks"
          rows={2}
          maxLength={1000}
          value={draft.remarks}
          onChange={(e) => set('remarks', e.target.value)}
        />
      </label>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={draft.acknowledge_leave}
          onChange={(e) => set('acknowledge_leave', e.target.checked)}
        />
        I acknowledge any conflict with approved leave.
      </label>
      <p className="form-note">
        <Moon size={15} />
        End times at or before the start time fall on the next day. Overlapping shifts are blocked.
      </p>
      <div className="form-actions schedule-editor-actions">
        {row?.id && (
          <button
            type="button"
            className="secondary text-red"
            disabled={busy}
            onClick={() => onRemove(row)}
          >
            <Trash2 size={16} />
            Delete schedule
          </button>
        )}
        <button type="button" className="secondary" onClick={onClose} disabled={busy}>
          Close
        </button>
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : row?.id ? 'Save changes' : 'Save schedule'}
        </button>
      </div>
    </ValidatedForm>
  );
}
