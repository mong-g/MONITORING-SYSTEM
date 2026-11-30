export type InputRule = 'person-name' | 'letters' | 'employee-id' | 'contact' | 'integer';

// Preserve accented names and common name separators without accepting digits.
const personName = /^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u;
const letters = /^(?=.*\p{L})[\p{L}\p{M} .'\u2019&()/\-]+$/u;
const employeeId = /^[0-9]{8}$/;
const philippineMobile = /^(?:\+63|0)?9[0-9]{9}$/;

export function mobileLocalPart(value: string) {
  return value.trim().replace(/^(?:\+63|0)/, '');
}

export function formatPhilippineMobile(value: string) {
  const normalized = value.trim();
  if (!normalized) return '';
  if (!philippineMobile.test(normalized)) throw new Error('Invalid Philippine mobile number.');
  return '+63' + mobileLocalPart(normalized);
}

// Permit incomplete values while typing; inputError still validates the finished field.
export function filterInput(rule: InputRule, value: string) {
  if (rule === 'person-name') return value.replace(/[^\p{L}\p{M} '\u2019-]/gu, '');
  if (rule === 'letters') return value.replace(/[^\p{L}\p{M} .'\u2019&()/\-]/gu, '');
  const digits = value.replace(/[^0-9]/g, '');
  if (rule === 'contact') {
    const local = digits.replace(/^(?:63|0)/, '');
    return local.startsWith('9') ? local.slice(0, 10) : '';
  }
  return rule === 'employee-id' ? digits.slice(0, 8) : digits;
}

export function inputError(rule: InputRule, value: unknown, label: string, required = true) {
  if (value === '' || value === undefined || value === null) {
    return required ? `Enter ${label}.` : '';
  }
  if (rule === 'integer') {
    const valid =
      (typeof value === 'number' && Number.isSafeInteger(value) && value >= 0) ||
      (typeof value === 'string' && /^[0-9]+$/.test(value) && Number.isSafeInteger(Number(value)));
    return valid ? '' : `${label} must contain whole numbers only (0–9).`;
  }
  if (typeof value !== 'string') return `Enter a valid ${label}.`;
  const normalized = value.trim().normalize('NFC');
  if (!normalized) return required ? `Enter ${label}.` : '';
  if (rule === 'person-name')
    return personName.test(normalized)
      ? ''
      : `${label} must contain letters only. Spaces, hyphens, and apostrophes are allowed.`;
  if (rule === 'letters')
    return letters.test(normalized)
      ? ''
      : `${label} must contain letters and normal separators, without numbers.`;
  if (rule === 'employee-id')
    return employeeId.test(value) ? '' : `${label} must contain exactly 8 digits (0–9).`;
  return philippineMobile.test(normalized)
    ? ''
    : `${label} must contain exactly 10 digits after +63, starting with 9 (digits only). +63 replaces the leading 0.`;
}
