'use client';
import { useId, useState, type InputHTMLAttributes } from 'react';

export default function PasswordInput({
  visibilityLabel,
  id,
  ...props
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { visibilityLabel: string }) {
  const [visible, setVisible] = useState(false);
  const generatedId = useId();
  const inputId = id || generatedId;
  return (
    <span className="password-input">
      <input
        {...props}
        id={inputId}
        type={visible ? 'text' : 'password'}
        aria-label={props['aria-label'] || visibilityLabel}
      />
      <button
        type="button"
        className="password-toggle"
        aria-controls={inputId}
        aria-label={`${visible ? 'Hide' : 'Show'} ${visibilityLabel.toLowerCase()}`}
        aria-pressed={visible}
        onClick={() => setVisible((value) => !value)}
      >
        {visible ? 'Hide' : 'Show'}
      </button>
    </span>
  );
}
