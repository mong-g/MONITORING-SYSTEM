import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  filterInput,
  formatPhilippineMobile,
  inputError,
  mobileLocalPart,
} from '../src/lib/validation.ts';

test('typing filters keep international names and separators while removing numbers and symbols', () => {
  assert.equal(filterInput('person-name', 'Jo5sé!'), 'José');
  assert.equal(
    filterInput('person-name', 'María Clara O’Neil-Dela Cruz 123'),
    'María Clara O’Neil-Dela Cruz ',
  );
  assert.equal(filterInput('person-name', 'Jose\u0301 李😀'), 'Jose\u0301 李');
  assert.equal(filterInput('person-name', 'Ana-'), 'Ana-');
  assert.equal(
    filterInput('letters', 'IT12 / Staff3 (Support) & Bar!'),
    'IT / Staff (Support) & Bar',
  );
});

test('numeric typing and paste filters preserve leading zeroes and bound IDs and contacts', () => {
  assert.equal(filterInput('contact', '(0912) 345-6789abc'), '9123456789');
  assert.equal(filterInput('contact', '+63 912 345 6789'), '9123456789');
  assert.equal(filterInput('employee-id', '00ab123456789'), '00123456');
  assert.equal(filterInput('contact', '9' + '0'.repeat(20)), '9' + '0'.repeat(9));
  assert.equal(filterInput('contact', '8'), '');
  assert.equal(filterInput('integer', '6abc0'), '60');
  assert.equal(filterInput('integer', 'abc'), '');
});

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

test('Philippine mobile contacts require ten digits after +63 and normalize local or international formats', () => {
  for (const value of ['09123456789', '9123456789', '+639123456789']) {
    assert.equal(inputError('contact', value, 'Contact'), '');
    assert.equal(formatPhilippineMobile(value), '+639123456789');
    assert.equal(mobileLocalPart(value), '9123456789');
  }
  assert.equal(inputError('contact', '', 'Contact', false), '');
  for (const value of [
    '0912abc6789',
    '1e10',
    '+649123456789',
    '912345678',
    '91234567890',
    '08123456789',
    '123',
    '0'.repeat(16),
    9123456789,
  ])
    assert(inputError('contact', value, 'Contact'));
  assert.throws(() => formatPhilippineMobile('91234567890'));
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
