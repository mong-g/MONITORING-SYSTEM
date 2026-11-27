'use client';
import { useState, type FormHTMLAttributes } from 'react';
import { inputError, type InputRule } from '@/lib/validation';

export default function ValidatedForm({
  children,
  onSubmitCapture,
  onInputCapture,
  ...props
}: FormHTMLAttributes<HTMLFormElement>) {
  const [error, setError] = useState('');
  return (
    <form
      {...props}
      noValidate
      onInputCapture={(event) => {
        const field = event.target;
        if (
          field instanceof HTMLInputElement ||
          field instanceof HTMLTextAreaElement ||
          field instanceof HTMLSelectElement
        )
          field.setCustomValidity('');
        setError('');
        onInputCapture?.(event);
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
