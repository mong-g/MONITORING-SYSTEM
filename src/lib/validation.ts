export type InputRule = 'person-name' | 'letters' | 'employee-id' | 'contact' | 'integer';

// Preserve accented names and common name separators without accepting digits.
const personName = /^[\p{L}\p{M}]+(?:[ '\u2019-][\p{L}\p{M}]+)*$/u;
const letters = /^(?=.*\p{L})[\p{L}\p{M} .'\u2019&()/\-]+$/u;
const employeeId = /^[\p{L}\p{N}][\p{L}\p{N} ._/-]*$/u;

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
    return employeeId.test(normalized)
      ? ''
      : `${label} may contain letters, numbers, spaces, dots, hyphens, underscores, and slashes.`;
  return /^[0-9]{7,15}$/.test(normalized) ? '' : `${label} must contain 7–15 digits only (0–9).`;
}
