import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderPrintSchedule, scheduleFileName } from '../src/lib/print-schedule.ts';
import { renderSchedulePdf } from '../src/lib/schedule-pdf.ts';
import { shiftBounds } from '../src/lib/domain.ts';

function fixture() {
  return {
    user: { role: 'admin' },
    departments: [
      { id: 'it', name: 'IT' },
      { id: 'bar', name: 'BAR' },
    ],
    employees: [
      {
        id: 'a',
        department_id: 'it',
        first_name: 'Ana',
        last_name: 'Member',
        code: '00123456',
        position: 'Staff',
        active: 1,
        email: 'private@example.test',
        contact: '+639123456789',
      },
      {
        id: 'b',
        department_id: 'bar',
        first_name: 'Other',
        last_name: 'Department',
        code: '00123457',
        position: 'Staff',
        active: 1,
      },
      {
        id: 'c',
        department_id: 'it',
        first_name: 'Archived',
        last_name: 'History',
        code: '00123458',
        position: 'Staff',
        active: 0,
      },
      {
        id: 'd',
        department_id: 'it',
        first_name: 'Inactive',
        last_name: 'Without History',
        code: '00123459',
        position: 'Staff',
        active: 0,
      },
    ],
    schedules: [
      {
        id: 'night',
        employee_id: 'a',
        work_date: '2026-11-26',
        ...shiftBounds('2026-11-26', '21:00', '06:00'),
        type: 'work',
        state: 'published',
        remarks: 'Private schedule note',
      },
      {
        id: 'draft',
        employee_id: 'a',
        work_date: '2026-11-28',
        ...shiftBounds('2026-11-28', '14:15', '20:00'),
        type: 'work',
        state: 'draft',
      },
      {
        id: 'absent',
        employee_id: 'a',
        work_date: '2026-11-30',
        ...shiftBounds('2026-11-30', '08:00', '17:00'),
        type: 'work',
        state: 'published',
        attendance_confirmation: 'absent',
      },
      {
        id: 'old',
        employee_id: 'c',
        work_date: '2026-11-27',
        ...shiftBounds('2026-11-27', '06:00', '15:00'),
        type: 'work',
        state: 'published',
      },
      {
        id: 'cancelled',
        employee_id: 'a',
        work_date: '2026-11-29',
        ...shiftBounds('2026-11-29', '10:15', '17:00'),
        type: 'work',
        state: 'cancelled',
      },
    ],
    leaves: [
      {
        employee_id: 'a',
        status: 'approved',
        starts_on: '2026-12-01',
        ends_on: '2026-12-01',
        reason: 'Private leave reason',
      },
    ],
    roster_settings: [
      {
        department_id: 'it',
        title: 'IT WORKING SCHEDULE',
        copy_label: 'OFFICIAL COPY',
        notes: 'Bring your ID.\nUse the staff entrance.',
      },
    ],
  };
}

test('print document is a fixed cutoff with full cell colors, history and no live dashboard code', () => {
  const data = fixture();
  const before = JSON.stringify(data);
  const html = renderPrintSchedule(data, 'it', '2026-11-30', '', 'test-nonce');
  assert(html.includes('26 Nov 2026 – 10 Dec 2026'));
  assert(html.includes('Ana Member'));
  assert(html.includes('Archived History'));
  assert(!html.includes('Other Department'));
  assert(!html.includes('Inactive Without History'));
  assert(html.includes('assignment night'));
  assert(html.includes('assignment absent'));
  assert(html.includes('assignment leave'));
  assert(!html.includes('+1 DAY'));
  assert(html.includes('2100H – 0600H'));
  assert(!html.includes('DRAFT'));
  assert(!html.includes('>Draft<'));
  assert(!html.includes('class="draft"'));
  assert(html.includes('1415H'));
  assert(html.includes('id="print-schedule" type="button">Print</button>'));
  assert.match(html, /href="\/print\/schedule\?[^"\s]*format=pdf">Save PDF<\/a>/);
  assert(html.includes('<title>it-schedule</title>'));
  assert(html.includes('OFFICIAL COPY'));
  for (const secret of [
    'Developed by Elijah Ortega',
    ...data.employees.map((employee) => employee.code),
    'private@example.test',
    '+639123456789',
    'Private leave reason',
    'Private schedule note',
    '1015H',
  ])
    assert(!html.includes(secret));
  for (const liveCode of [
    '_next/',
    'setInterval',
    'setTimeout',
    'beforeprint',
    'afterprint',
    'backdrop-filter',
    'container-type',
    ':has(',
    'cqw',
  ])
    assert(!html.includes(liveCode));
  assert(html.includes("addEventListener('click',async function()"));
  assert.equal((html.match(/fetch\(/g) || []).length, 1);
  assert(html.includes('format=check'));
  assert(html.includes('if(!response.ok||!result.ok)'));
  assert.equal((html.match(/window\.print\(\)/g) || []).length, 1);
  assert(html.includes('nonce="test-nonce"'));
  assert.equal(JSON.stringify(data), before);
});

test('print search and monitoring preserve published-only access without showing archived staff', () => {
  const data = fixture();
  assert(!renderPrintSchedule(data, 'it', '2026-11-30', 'Archived').includes('Ana Member'));
  data.user.role = 'monitor';
  const html = renderPrintSchedule(data, 'it', '2026-11-30');
  assert(!html.includes('DRAFT'));
  assert(!html.includes('1415H'));
  assert(!html.includes('Archived History'));
  assert(html.includes('2100H – 0600H'));
  assert(!html.includes('Developed by Elijah Ortega'));
  assert(!html.includes(data.employees[0].code));
});

test('PDF download creates a standalone landscape document for the authorized selection', async () => {
  const data = fixture();
  const before = JSON.stringify(data);
  const pdf = await renderSchedulePdf(data, 'it', '2026-11-30');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.match(pdf.toString('latin1'), /\/MediaBox \[0 0 841\.89 595\.28\]/);
  assert.match(pdf.toString('latin1'), /%%EOF/);
  assert.match(pdf.toString('latin1'), /\/Count 1\b/);
  assert.equal(JSON.stringify(data), before);
  await assert.rejects(renderSchedulePdf(data, 'missing', '2026-11-30'), /Department not found/);
});

test('print and PDF filenames follow the selected department with safe filenames', () => {
  assert.equal(scheduleFileName('ADMIN'), 'admin-schedule.pdf');
  assert.equal(scheduleFileName('CONCIERGE'), 'concierge-schedule.pdf');
  assert.equal(scheduleFileName('SLOT MACHINE TECHNICIAN'), 'slot-machine-technician-schedule.pdf');
  assert.equal(scheduleFileName('../../BAR\r\n"'), 'bar-schedule.pdf');
  const data = fixture();
  data.departments[0].name = 'CONCIERGE';
  const html = renderPrintSchedule(data, 'it', '2026-11-30');
  assert(html.includes('<title>concierge-schedule</title>'));
  assert(html.includes('format=pdf">Save PDF</a>'));
});

test('print headings, names and notes cannot inject HTML or scripts', () => {
  const data = fixture();
  data.roster_settings[0].title = '</style><script>alert(1)</script>';
  data.roster_settings[0].notes = '<img src=x onerror=alert(1)>';
  data.employees[0].first_name = '<svg onload=alert(1)>';
  const html = renderPrintSchedule(data, 'it', '2026-11-30');
  assert.equal((html.match(/<script/g) || []).length, 1);
  assert(!html.includes('<img src=x'));
  assert(!html.includes('<svg onload'));
  assert(html.includes('&lt;script&gt;'));
  assert(html.includes('&lt;img'));
  assert.throws(() => renderPrintSchedule(data, 'missing', '2026-11-30'), /Department not found/);
});
