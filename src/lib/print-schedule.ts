import type { Row } from './domain.ts';
import type { CoverageIssue } from './schedule-coverage.ts';
import {
  companyCutoff,
  cutoffLabel,
  ROSTER_PRESETS,
  rosterColor,
  rosterDates,
  rosterLabel,
  rosterLeaveConflict,
  rosterPeriod,
  sortRosterEmployees,
} from './roster.ts';

function escape(value: unknown) {
  return String(value ?? '').replace(
    /[&<>"']/g,
    (character) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]!,
  );
}

export function scheduleFileName(departmentName: string) {
  const name =
    departmentName
      .normalize('NFKD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 100) || 'department';
  return `${name}-schedule.pdf`;
}

export function renderScheduleCoverageError(
  departmentName: string,
  role: string,
  issues: CoverageIssue[],
) {
  const format = new Intl.DateTimeFormat('en-PH', {
    timeZone: 'Asia/Manila',
    weekday: 'short',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Incomplete schedule coverage</title><style>
  *{box-sizing:border-box}body{margin:0;padding:24px;background:#111417;color:#f2f2ef;font:16px/1.6 Arial,sans-serif}main{max-width:850px;margin:24px auto;padding:28px;border:1px solid #55504a;border-radius:14px;background:#1c2024}h1{font-size:26px;line-height:1.3;color:#f1cb75}p{color:#cbd0d6}li{padding:12px 0;border-bottom:1px solid #41464d}li span{display:block;color:#f5c3bc}ul{list-style:none;padding:0}a{display:inline-block;background:#d4af57;color:#111;padding:10px 18px;border-radius:6px;text-decoration:none;font-weight:bold}code{color:#f1cb75} @media(max-width:480px){body{padding:12px}main{padding:18px}h1{font-size:22px}}
  </style></head><body><main><h1>Cannot print or save this schedule</h1><p role="alert"><strong>${escape(departmentName)}</strong> has missing shift coverage on ${issues.length} ${issues.length === 1 ? 'date' : 'dates'}. Complete these assignments before printing or saving a PDF.</p><ul>${issues.map((issue) => `<li><strong>${escape(format.format(new Date(issue.date + 'T12:00:00+08:00')))} <code>${issue.date}</code></strong><span>Missing: ${issue.missing.map((shift) => `${shift.label} (${shift.start.replace(':', '')}H - ${shift.end.replace(':', '')}H${shift.key === 'night' ? ', next day' : ''})`).join('; ')}</span></li>`).join('')}</ul><p>Each date requires a published morning, mid, and night assignment. OFF, approved leave, confirmed absences, and unpublished assignments do not count. Office and custom assignments are allowed, but do not replace a missing standard shift.</p><a href="/${escape(role)}/schedules">Back to employee scheduling</a></main></body></html>`;
}

const css = `
@page{size:A4 landscape;margin:8mm}
*{box-sizing:border-box}
body{margin:0;background:#e9edf0;color:#111;font-family:Arial,Helvetica,sans-serif;font-size:12px}
.toolbar{max-width:1100px;margin:20px auto;padding:0 16px;display:flex;align-items:center;flex-wrap:wrap;gap:12px}
.toolbar p{flex:1 1 280px;margin:0;color:#3c4652;line-height:1.5}
.toolbar button,.toolbar a{padding:11px 16px;border:1px solid #b8bdc4;border-radius:6px;text-decoration:none;font:inherit;cursor:pointer;background:white;color:#111}
.toolbar button{background:#d4af57;border-color:#b48d3e;font-weight:bold}
.sheet{width:calc(100% - 32px);max-width:281mm;margin:20px auto;padding:12px;background:white}
table{width:100%;border-collapse:collapse;table-layout:fixed}
col.number{width:2.2%}col.name{width:14.2%}
thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}
th,td{border:0.25mm solid #333;padding:0;vertical-align:top;font-size:7pt;background-clip:padding-box}
.heading{padding:3mm;font-size:11pt;text-align:center}
.copy{display:block;text-align:right;color:#a12020;font-weight:normal;font-size:7pt;margin-top:1mm;overflow-wrap:anywhere}
.period{padding:2.5mm;font-size:8pt;text-align:center}.cutoff{display:block;font-size:7pt;font-weight:normal;margin-top:1mm}
.date th{background:#aebdce;padding:1.5mm 0.3mm;text-align:center;font-size:7pt}.date th:first-child{text-align:left;padding-left:1mm;overflow-wrap:anywhere}
.weekday th{background:#dedede;text-align:center;padding:1.2mm 0.3mm;font-size:6pt}
.employee{padding:1.5mm;background:#dce8f0;text-align:left;overflow-wrap:anywhere;font-weight:normal;line-height:1.35}
.employee strong{display:block;font-size:7.5pt}.employee span,.employee small{display:block;margin-top:0.6mm;font-size:6.5pt}
.row-number{text-align:center;vertical-align:middle;font-size:7pt}.assignment{text-align:center;vertical-align:top;min-height:10mm}
.shift{min-height:10mm;padding:2mm 0.3mm;font-size:6pt;line-height:1.35;overflow-wrap:anywhere}
.shift+.shift{border-top:0.25mm dotted #555}.note{display:block;font-size:5.5pt;margin-top:0.8mm}
.morning{background:#f4b183}.afternoon{background:#a9d18e}.night{background:#00b0f0}.office{background:#b9dde4}.off{background:#ffdd66}.leave{background:#e6d7f5}.absent{background:#f6c8c8}
.conflict{color:#8c1c1c;font-weight:bold}
.legend{display:flex;flex-wrap:wrap;gap:2mm 4mm;padding:3mm 0;font-size:7pt;break-inside:avoid}.legend span{display:flex;gap:1.5mm;align-items:center}.legend i{display:inline-block;width:4mm;height:3mm;border:0.2mm solid #777}
.notes{white-space:pre-wrap;overflow-wrap:anywhere;font-size:8pt;line-height:1.5;padding:3mm 0;break-inside:avoid}
.empty{padding:8mm;text-align:center}
@media print{body{background:white}.toolbar{display:none}.sheet{width:100%;max-width:none;margin:0;padding:0}html{print-color-adjust:exact;-webkit-print-color-adjust:exact}}
`;

// Use the same authorized selection for the HTML preview and PDF download.
export function printScheduleData(data: Row, departmentId: string, date: string, search = '') {
  const department = data.departments.find((d: Row) => d.id === departmentId);
  if (!department) throw new Error('Department not found.');
  const period = companyCutoff(date);
  const dates = rosterDates(period.start, period.days);
  const editable = ['admin', 'concierge'].includes(data.user.role);
  const schedules = (data.schedules || []).filter(
    (s: Row) =>
      s.state !== 'cancelled' &&
      (editable || s.state === 'published') &&
      s.work_date >= period.start &&
      s.work_date <= period.end,
  );
  const assigned = new Map<string, Row[]>();
  for (const s of schedules) {
    const key = `${s.employee_id}:${s.work_date}`;
    assigned.set(key, [...(assigned.get(key) || []), s]);
  }
  const employees = (data.employees || data.rows).filter(
    (e: Row) =>
      e.department_id === departmentId &&
      (e.active || (editable && schedules.some((s: Row) => s.employee_id === e.id))) &&
      `${e.first_name} ${e.last_name} ${e.code} ${e.position}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const leaves = (data.roster_leaves || data.leaves || []).filter(
    (l: Row) => l.status === 'approved',
  );
  const settings = data.roster_settings?.find((s: Row) => s.department_id === departmentId);
  const title = settings?.title || `ONYX CASINO ${department.name} DEPARTMENT WORKING SCHEDULE`;
  return {
    department,
    period,
    dates,
    employees: sortRosterEmployees(data, departmentId, employees),
    assigned,
    leaves,
    settings,
    title,
  };
}

// Render a frozen document without dashboard scripts, polling, containment or glass effects.
export function renderPrintSchedule(
  data: Row,
  departmentId: string,
  date: string,
  search = '',
  nonce = '',
) {
  const { department, period, dates, employees, assigned, leaves, settings, title } =
    printScheduleData(data, departmentId, date, search);
  const pdfQuery = new URLSearchParams({
    department: departmentId,
    date: period.start,
    format: 'pdf',
  });
  if (search) pdfQuery.set('search', search);
  const checkQuery = new URLSearchParams(pdfQuery);
  checkQuery.set('format', 'check');
  const previewQuery = new URLSearchParams(pdfQuery);
  previewQuery.delete('format');
  const rows = employees
    .map(
      (e: Row, index: number) =>
        `<tr><td class="row-number">${index + 1}</td><th scope="row" class="employee"><strong>${escape(e.first_name)} ${escape(e.last_name)}</strong><span>${escape(e.position)}</span>${e.active ? '' : '<small>Inactive — history only</small>'}</th>${dates
          .map((day) => {
            const shifts = assigned.get(`${e.id}:${day}`) || [];
            const leave = leaves.some(
              (l: Row) => l.employee_id === e.id && l.starts_on <= day && l.ends_on >= day,
            );
            const lastColor = leave
              ? 'leave'
              : shifts.length
                ? rosterColor(shifts[shifts.length - 1])
                : '';
            return `<td class="assignment ${lastColor}">${shifts
              .map(
                (s) =>
                  `<div class="shift ${rosterColor(s)}">${escape(rosterLabel(s))}${rosterLeaveConflict(s, leaves) ? '<span class="note conflict">Leave conflict</span>' : ''}</div>`,
              )
              .join('')}${leave ? '<div class="shift leave">LEAVE</div>' : ''}</td>`;
          })
          .join('')}</tr>`,
    )
    .join('');
  const weekday = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'short' });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escape(scheduleFileName(department.name).slice(0, -4))}</title><style>${css}</style></head><body>
<div class="toolbar"><p>This is a fixed preview of the selected department and cutoff. Choose Print for a printer, or Save PDF to download a file.</p><button id="print-schedule" type="button">Print</button><a href="/print/schedule?${escape(pdfQuery)}">Save PDF</a><a href="/${escape(data.user.role)}/schedules">Back to schedules</a><p id="print-error" role="alert"></p></div>
<main class="sheet"><table><colgroup><col class="number"><col class="name">${dates.map(() => '<col>').join('')}</colgroup><thead><tr><th class="heading" colspan="${dates.length + 2}">${escape(title)}<span class="copy">${escape(settings?.copy_label ?? 'ONYX CASINO COPY')}</span></th></tr><tr><th class="period" colspan="${dates.length + 2}">${escape(rosterPeriod(dates))}<span class="cutoff">CUTOFF: ${escape(cutoffLabel(period))}</span></th></tr><tr class="date"><th colspan="2">${escape(department.name)}</th>${dates.map((day) => `<th scope="col">${Number(day.slice(-2))}</th>`).join('')}</tr><tr class="weekday"><th scope="col">NO.</th><th scope="col">NAME / POSITION</th>${dates.map((day) => `<th scope="col">${weekday.format(new Date(day + 'T12:00:00+08:00')).toUpperCase()}</th>`).join('')}</tr></thead><tbody>${rows || `<tr><td colspan="${dates.length + 2}" class="empty">No employees match this department and search.</td></tr>`}</tbody></table>
${settings?.notes ? `<div class="notes"><strong>NOTES</strong>\n${escape(settings.notes)}</div>` : ''}
<div class="legend">${ROSTER_PRESETS.map((p) => `<span><i class="${p.color}"></i>${p.label}</span>`).join('')}<span><i class="leave"></i>LEAVE (approved)</span><span><i class="absent"></i>ABSENT (confirmed)</span></div></main>
<script nonce="${escape(nonce)}">document.getElementById('print-schedule').addEventListener('click',async function(){this.disabled=true;document.getElementById('print-error').textContent='';try{const response=await fetch('/print/schedule?${checkQuery}',{cache:'no-store'});const result=await response.json();if(!response.ok||!result.ok){window.location.assign('/print/schedule?${previewQuery}');return;}window.print();}catch{document.getElementById('print-error').textContent='Could not verify shift coverage. Check your connection and try again.';}finally{this.disabled=false;}});</script></body></html>`;
}
