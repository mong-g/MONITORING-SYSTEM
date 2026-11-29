import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inputError } from '../src/lib/validation.ts';

test('names accept international letters and name separators but reject digits and symbols', () => {
  for (const name of ['José', 'María Clara', "O'Neil", 'Dela-Cruz', '李', 'Jose\u0301'])
    assert.equal(inputError('person-name', name, 'First name'), '', name);
  for (const name of ['Juan123', '123', 'Juan@', '   ', '👑', {}, ['Juan']])
    assert(inputError('person-name', name, 'First name'));
});

test('department and position fields reject digits while allowing ordinary separators', () => {
  for (const name of ['IT', 'SLOT MACHINE TECHNICIAN', 'Food & Beverage', 'Supervisor (IT)'])
    assert.equal(inputError('letters', name, 'Department'), '');
  for (const name of ['IT123', '123', 'BAR!', 'IT\nADMIN'])
    assert(inputError('letters', name, 'Department'));
});

test('contact numbers preserve leading zeroes and reject letters or numeric notation', () => {
  assert.equal(inputError('contact', '09123456789', 'Contact'), '');
  assert.equal(inputError('contact', '', 'Contact', false), '');
  for (const value of ['0912abc6789', '1e10', '+639123456789', '123', '0'.repeat(16), 9123456789])
    assert(inputError('contact', value, 'Contact'));
});

test('whole number fields reject blank, fractional, signed, exponential, and wrong-type values', () => {
  for (const value of [0, 60, '0', '60']) assert.equal(inputError('integer', value, 'Minutes'), '');
  for (const value of [
    '',
    ' ',
    '-1',
    '+1',
    '1.5',
    '1e1',
    '0x10',
    null,
    true,
    [],
    {},
    Infinity,
    1.5,
  ])
    assert(inputError('integer', value, 'Minutes'));
});

test('employee IDs require exactly eight ASCII digits and preserve leading zeroes', () => {
  for (const value of ['12345678', '00123456', '00000000'])
    assert.equal(inputError('employee-id', value, 'Employee ID'), '');
  for (const value of [
    '1234567',
    '123456789',
    'IT-001',
    '1234 5678',
    '1234-5678',
    '1234567a',
    ' 12345678',
    '12345678 ',
    '１２３４５６７８',
    '١٢٣٤٥٦٧٨',
    '+1234567',
    '1.234567',
    '1e234567',
    '<script>',
    12345678,
    null,
  ])
    assert(inputError('employee-id', value, 'Employee ID'));
});
