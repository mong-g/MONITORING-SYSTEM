'use client';
import { useState, type FormHTMLAttributes } from 'react';
import { filterInput, inputError, type InputRule } from '@/lib/validation';

type TextField = HTMLInputElement | HTMLTextAreaElement;
function ruledField(target: EventTarget): TextField | null {
  if (!(target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement)) return null;
  return ['person-name', 'letters', 'employee-id', 'contact', 'integer'].includes(
    target.dataset.inputRule || '',
  )
    ? target
    : null;
}
function writeField(field: TextField, value: string, cursor: number) {
  // Bypass React's value tracker so the input event also updates controlled fields.
  const prototype =
    field instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value);
  if (field.selectionStart !== null) field.setSelectionRange(cursor, cursor);
}
function filterField(field: TextField) {
  const rule = field.dataset.inputRule as InputRule;
  const before = field.value;
  const filtered = filterInput(rule, before);
  const value = field.maxLength >= 0 ? filtered.slice(0, field.maxLength) : filtered;
  if (value === before) return false;
  const cursor = Math.min(
    filterInput(rule, before.slice(0, field.selectionStart ?? before.length)).length,
    value.length,
  );
  writeField(field, value, cursor);
  return true;
}

export default function ValidatedForm({
  children,
  onSubmitCapture,
  onInputCapture,
  onPasteCapture,
  onCompositionEndCapture,
  ...props
}: FormHTMLAttributes<HTMLFormElement>) {
  const [error, setError] = useState('');
  return (
    <form
      {...props}
      noValidate
      onInputCapture={(event) => {
        const field = event.target;
        const restricted = ruledField(field);
        if (restricted && !(event.nativeEvent as InputEvent).isComposing) filterField(restricted);
        if (
          field instanceof HTMLInputElement ||
          field instanceof HTMLTextAreaElement ||
          field instanceof HTMLSelectElement
        )
          field.setCustomValidity('');
        setError('');
        onInputCapture?.(event);
      }}
      onPasteCapture={(event) => {
        onPasteCapture?.(event);
        if (event.defaultPrevented) return;
        const field = ruledField(event.target);
        if (!field || field.disabled || field.readOnly) return;
        const rule = field.dataset.inputRule as InputRule;
        const start = field.selectionStart ?? field.value.length;
        const end = field.selectionEnd ?? start;
        const limit = rule === 'employee-id' ? 8 : rule === 'contact' ? 10 : field.maxLength;
        const available =
          limit < 0 ? Infinity : Math.max(0, limit - (field.value.length - (end - start)));
        const pasted = event.clipboardData.getData('text');
        const inserted = (
          rule === 'contact' && start > 0
            ? pasted.replace(/[^0-9]/g, '')
            : filterInput(rule, pasted)
        ).slice(0, available);
        event.preventDefault();
        writeField(
          field,
          field.value.slice(0, start) + inserted + field.value.slice(end),
          start + inserted.length,
        );
        field.dispatchEvent(new Event('input', { bubbles: true }));
      }}
      onCompositionEndCapture={(event) => {
        const field = ruledField(event.target);
        if (field && filterField(field)) field.dispatchEvent(new Event('input', { bubbles: true }));
        onCompositionEndCapture?.(event);
      }}
      onSubmitCapture={(event) => {
        const fields = Array.from(event.currentTarget.elements);
        for (const field of fields) {
          if (
            !(
              field instanceof HTMLInputElement ||
              field instanceof HTMLTextAreaElement ||
              field instanceof HTMLSelectElement
            ) ||
            field.disabled
          )
            continue;
          field.setCustomValidity('');
          const label = field.dataset.fieldLabel || field.name.replaceAll('_', ' ') || 'this field';
          const rule = field.dataset.inputRule as InputRule | undefined;
          let message = rule ? inputError(rule, field.value, label, field.required) : '';
          if (
            !message &&
            field.required &&
            field instanceof HTMLInputElement &&
            field.type !== 'password' &&
            !field.value.trim()
          )
            message = `Enter ${label}.`;
          if (!message && rule === 'integer') {
            const minimum = field.getAttribute('min'),
              maximum = field.getAttribute('max');
            if (minimum !== null && Number(field.value) < Number(minimum))
              message = `${label} must be at least ${minimum}.`;
            if (maximum !== null && Number(field.value) > Number(maximum))
              message = `${label} must be ${maximum} or less.`;
          }
          field.setCustomValidity(message);
          if (!field.checkValidity()) {
            event.preventDefault();
            event.stopPropagation();
            setError(message || `${label}: ${field.validationMessage}`);
            field.reportValidity();
            return;
          }
        }
        setError('');
        onSubmitCapture?.(event);
      }}
    >
      {error && (
        <div className="error" role="alert">
          {error}
        </div>
      )}
      {children}
    </form>
  );
}
