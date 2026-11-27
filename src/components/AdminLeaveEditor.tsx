'use client';
import ValidatedForm from './ValidatedForm';
import { useState } from 'react';
import { ShieldCheck, Trash2 } from 'lucide-react';
import type { Row } from '@/lib/domain';

export default function AdminLeaveEditor({
  row,
  employees,
  types,
  date,
  busy,
  onSave,
  onClose,
  onRemove,
}: {
  row?: Row;
  employees: Row[];
  types: Row[];
  date: string;
  busy: boolean;
  onSave: (values: Row) => void;
  onClose: () => void;
  onRemove: (row: Row) => void;
}) {
  const [draft, setDraft] = useState(() => ({
    employee_id: row?.employee_id || '',
    type_id: row?.type_id || types[0]?.id || '',
    starts_on: row?.starts_on || date,
    ends_on: row?.ends_on || date,
    reason: row?.reason || '',
    replace_conflicting_schedules: false,
  }));
  const set = (key: string, value: string | boolean) => setDraft((d) => ({ ...d, [key]: value }));
  return (
    <ValidatedForm
      className="form-body"
      onSubmit={(e) => {
        e.preventDefault();
        onSave({ ...draft, id: row?.id });
      }}
    >
      <div className="policy-note">
        <ShieldCheck size={20} />
        <div>
          <strong>Administrator-approved leave</strong>
          <p>This marks the employee On Leave for the chosen dates. Reasons remain private.</p>
        </div>
      </div>
      <label>
        Employee
        <select
          value={draft.employee_id}
          onChange={(e) => set('employee_id', e.target.value)}
          required
          disabled={!!row?.id}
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
        Leave type
        <select value={draft.type_id} onChange={(e) => set('type_id', e.target.value)} required>
          {types.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>
      <div className="form-grid">
        <label>
          Start date
          <input
            type="date"
            value={draft.starts_on}
            onChange={(e) => set('starts_on', e.target.value)}
            required
          />
        </label>
        <label>
          End date
          <input
            type="date"
            min={draft.starts_on}
            value={draft.ends_on}
            onChange={(e) => set('ends_on', e.target.value)}
            required
          />
        </label>
      </div>
      <label>
        Reason (confidential)
        <textarea
          rows={3}
          maxLength={2000}
          value={draft.reason}
          onChange={(e) => set('reason', e.target.value)}
          required
        />
      </label>
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={draft.replace_conflicting_schedules}
          onChange={(e) => set('replace_conflicting_schedules', e.target.checked)}
        />
        Replace overlapping scheduled shifts or OFF days with this leave.
      </label>
      <p className="form-note">
        Replacing assignments keeps cancelled records in history. Overnight shifts overlapping these
        dates are included. Recorded attendance cannot be replaced.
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
            Remove leave
          </button>
        )}
        <button type="button" className="secondary" onClick={onClose} disabled={busy}>
          Close
        </button>
        <button className="primary" disabled={busy}>
          {busy ? 'Saving…' : 'Save approved leave'}
        </button>
      </div>
    </ValidatedForm>
  );
}
