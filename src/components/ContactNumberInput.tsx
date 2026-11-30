'use client';
import { useId } from 'react';
import { mobileLocalPart } from '@/lib/validation';

export default function ContactNumberInput({ defaultValue = '' }: { defaultValue?: string }) {
  const hintId = useId();
  return (
    <>
      <span className="contact-number-field">
        <span className="contact-country-code" aria-hidden="true">
          +63
        </span>
        <input
          name="contact"
          type="tel"
          inputMode="numeric"
          aria-label="Contact number"
          aria-describedby={hintId}
          data-input-rule="contact"
          data-field-label="Contact number"
          pattern="9[0-9]{9}"
          minLength={10}
          maxLength={10}
          defaultValue={mobileLocalPart(defaultValue)}
          placeholder="9XXXXXXXXX"
        />
      </span>
      <small id={hintId}>10 digits starting with 9. +63 replaces the leading 0.</small>
    </>
  );
}
