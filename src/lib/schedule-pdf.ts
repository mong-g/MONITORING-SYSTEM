import PDFDocument from 'pdfkit';
import type { Row } from './domain.ts';
import { printScheduleData, scheduleFileName } from './print-schedule.ts';
import {
  cutoffLabel,
  ROSTER_PRESETS,
  rosterColor,
  rosterLabel,
  rosterLeaveConflict,
  rosterPeriod,
} from './roster.ts';

const colors: Record<string, string> = {
  morning: '#f4b183',
  afternoon: '#a9d18e',
  night: '#00b0f0',
  office: '#b9dde4',
  off: '#ffdd66',
  leave: '#e6d7f5',
  absent: '#f6c8c8',
};
type Block = { text: string; color: string };

/** Draw a PDF directly on the server; no browser, print dialog or external service. */
export async function renderSchedulePdf(
  data: Row,
  departmentId: string,
  date: string,
  search = '',
) {
  const { department, period, dates, employees, assigned, leaves, settings, title } =
    printScheduleData(data, departmentId, date, search);
  const doc = new PDFDocument({
    size: 'A4',
    layout: 'landscape',
    margin: 23,
    bufferPages: true,
    info: { Title: scheduleFileName(department.name) },
  });
  const chunks: Buffer[] = [];
  const complete = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  const left = 23,
    width = doc.page.width - left * 2,
    bottom = doc.page.height - 35;
  const numberWidth = width * 0.022,
    nameWidth = width * 0.142;
  const dayWidth = (width - numberWidth - nameWidth) / dates.length;
  const text = (
    value: string,
    x: number,
    y: number,
    w: number,
    size = 7,
    bold = false,
    align: 'left' | 'center' | 'right' = 'left',
  ) => {
    doc
      .font(bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(size)
      .fillColor('#111')
      .text(value, x + 3, y + 4, { width: w - 6, align, lineGap: 1 });
  };
  const height = (value: string, w: number, size = 7, bold = false) =>
    doc
      .font(bold ? 'Helvetica-Bold' : 'Helvetica')
      .fontSize(size)
      .heightOfString(value, { width: w - 6, lineGap: 1 }) + 8;
  const box = (x: number, y: number, w: number, h: number, color = '#ffffff') => {
    doc.rect(x, y, w, h).fillAndStroke(color, '#333');
  };
  const weekday = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'short' });
  let y = 23;
  const header = () => {
    y = 23;
    const titleHeight = Math.max(27, height(title, width, 11, true));
    box(left, y, width, titleHeight);
    text(title, left, y, width, 11, true, 'center');
    y += titleHeight;
    const copy = String(settings?.copy_label ?? 'ONYX CASINO COPY');
    if (copy) {
      const h = height(copy, width, 6);
      box(left, y, width, h);
      text(copy, left, y, width, 6, false, 'right');
      y += h;
    }
    const heading = `${rosterPeriod(dates)}\nCUTOFF: ${cutoffLabel(period)}`;
    const h = height(heading, width, 8, true);
    box(left, y, width, h);
    text(heading, left, y, width, 8, true, 'center');
    y += h;
    box(left, y, numberWidth + nameWidth, 19, '#aebdce');
    text(department.name, left, y, numberWidth + nameWidth, 7, true);
    dates.forEach((day, i) => {
      const x = left + numberWidth + nameWidth + i * dayWidth;
      box(x, y, dayWidth, 19, '#aebdce');
      text(String(Number(day.slice(-2))), x, y, dayWidth, 7, true, 'center');
    });
    y += 19;
    box(left, y, numberWidth, 17, '#dedede');
    text('NO.', left, y, numberWidth, 5.5, true, 'center');
    box(left + numberWidth, y, nameWidth, 17, '#dedede');
    text('NAME / POSITION', left + numberWidth, y, nameWidth, 6, true, 'center');
    dates.forEach((day, i) => {
      const x = left + numberWidth + nameWidth + i * dayWidth;
      box(x, y, dayWidth, 17, '#dedede');
      text(
        weekday.format(new Date(day + 'T12:00:00+08:00')).toUpperCase(),
        x,
        y,
        dayWidth,
        6,
        true,
        'center',
      );
    });
    y += 17;
  };
  const newPage = () => {
    doc.addPage();
    header();
  };
  doc.lineWidth(0.6);
  header();
  employees.forEach((employee: Row, index: number) => {
    const name = `${employee.first_name} ${employee.last_name}`;
    const details = `${employee.position || ''}${employee.active ? '' : '\nInactive - history only'}`;
    const cells: Block[][] = dates.map((day) => {
      const blocks = (assigned.get(`${employee.id}:${day}`) || []).map((shift: Row) => {
        return {
          text: rosterLabel(shift) + (rosterLeaveConflict(shift, leaves) ? '\nLeave conflict' : ''),
          color: colors[rosterColor(shift)] || '#fff',
        };
      });
      if (
        leaves.some(
          (leave: Row) =>
            leave.employee_id === employee.id && leave.starts_on <= day && leave.ends_on >= day,
        )
      )
        blocks.push({ text: 'LEAVE', color: colors.leave });
      return blocks;
    });
    const nameHeight = height(name, nameWidth, 7.5, true);
    const rowHeight = Math.max(
      34,
      nameHeight + height(details, nameWidth, 6.5),
      ...cells.map((blocks) =>
        blocks.reduce((sum, block) => sum + Math.max(27, height(block.text, dayWidth, 5.5)), 0),
      ),
    );
    if (y + rowHeight > bottom) newPage();
    // Unusually many split shifts can span sheets; repeat the employee name on each segment.
    const totalHeight = rowHeight;
    let offset = 0;
    while (offset < totalHeight) {
      const segment = Math.min(totalHeight - offset, bottom - y);
      box(left, y, numberWidth, segment);
      text(String(index + 1), left, y, numberWidth, 6, false, 'center');
      box(left + numberWidth, y, nameWidth, segment, '#dce8f0');
      text(name, left + numberWidth, y, nameWidth, 7.5, true);
      text(details, left + numberWidth, y + nameHeight, nameWidth, 6.5);
      cells.forEach((blocks, i) => {
        const x = left + numberWidth + nameWidth + i * dayWidth;
        box(x, y, dayWidth, segment, blocks.at(-1)?.color);
        let blockY = 0;
        blocks.forEach((block) => {
          const h = Math.max(27, height(block.text, dayWidth, 5.5));
          const start = Math.max(blockY, offset),
            end = Math.min(blockY + h, offset + segment);
          if (end > start) {
            doc.save().rect(x, y, dayWidth, segment).clip();
            doc.rect(x, y + start - offset, dayWidth, end - start).fill(block.color);
            if (blockY > offset)
              doc
                .moveTo(x, y + blockY - offset)
                .lineTo(x + dayWidth, y + blockY - offset)
                .stroke('#333');
            text(block.text, x, y + blockY - offset, dayWidth, 5.5, false, 'center');
            doc.restore();
          }
          blockY += h;
        });
        doc.rect(x, y, dayWidth, segment).stroke('#333');
      });
      y += segment;
      offset += segment;
      if (offset < totalHeight) newPage();
    }
  });
  if (!employees.length) {
    box(left, y, width, 35);
    text('No employees match this department and search.', left, y + 6, width, 8, false, 'center');
    y += 35;
  }
  const legend = [
    ...ROSTER_PRESETS.map((p) => ({ label: p.label, color: colors[p.color] })),
    { label: 'LEAVE (approved)', color: colors.leave },
    { label: 'ABSENT (confirmed)', color: colors.absent },
  ];
  if (y + 26 > bottom) newPage();
  y += 9;
  let x = left;
  for (const item of legend) {
    const itemWidth = doc.font('Helvetica').fontSize(6).widthOfString(item.label) + 28;
    if (x + itemWidth > left + width) {
      x = left;
      y += 18;
    }
    box(x, y, 10, 8, item.color);
    text(item.label, x + 12, y - 4, itemWidth - 12, 6);
    x += itemWidth;
  }
  y += 20;
  if (settings?.notes) {
    // PDFKit paginates long notes; they cannot overlap the schedule rows.
    if (y + 25 > bottom) newPage();
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor('#111')
      .text(`NOTES\n${settings.notes}`, left, y, { width, lineGap: 3 });
  }
  const pages = doc.bufferedPageRange();
  for (let page = 0; page < pages.count; page++) {
    doc.switchToPage(page);
    doc
      .font('Helvetica')
      .fontSize(6)
      .fillColor('#555')
      .text(`Page ${page + 1} of ${pages.count}`, left, doc.page.height - 31, {
        width,
        align: 'right',
        lineBreak: false,
      });
  }
  doc.end();
  return complete;
}
