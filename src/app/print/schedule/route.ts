import { currentUser } from '@/lib/auth';
import { snapshot } from '@/lib/service';
import { companyCutoff } from '@/lib/roster';
import {
  renderPrintSchedule,
  renderScheduleCoverageError,
  scheduleFileName,
} from '@/lib/print-schedule';
import { scheduleCoverageIssues } from '@/lib/schedule-coverage';
import { renderSchedulePdf } from '@/lib/schedule-pdf';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const user = await currentUser();
    if (!user) return Response.redirect(new URL('/login', request.url), 303);
    if (!['admin', 'concierge', 'it', 'monitor'].includes(user.role))
      return new Response('Access denied.', { status: 403 });
    if (user.role === 'it' && user.must_change)
      return Response.redirect(new URL('/it/accounts', request.url), 303);
    const query = new URL(request.url).searchParams;
    const department = query.get('department') || '';
    const search = query.get('search') || '';
    let cutoff;
    try {
      if (!department || department.length > 100 || search.length > 200)
        throw Error('Invalid selection');
      cutoff = companyCutoff(query.get('date') || '');
    } catch {
      return new Response('Choose a valid department and cutoff date.', { status: 400 });
    }
    const data = await snapshot(user, cutoff.start);
    const selectedDepartment = data.departments.find(
      (d: Record<string, unknown>) => d.id === department,
    );
    if (!selectedDepartment) return new Response('Department not found.', { status: 404 });
    const issues = scheduleCoverageIssues(data, department, cutoff.start);
    if (query.get('format') === 'check')
      return Response.json(
        { ok: !issues.length, issues },
        { status: issues.length ? 409 : 200, headers: { 'Cache-Control': 'private, no-store' } },
      );
    if (issues.length)
      return new Response(renderScheduleCoverageError(selectedDepartment.name, user.role, issues), {
        status: 409,
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'private, no-store',
          'Referrer-Policy': 'no-referrer',
        },
      });
    if (query.get('format') === 'pdf') {
      const pdf = await renderSchedulePdf(data, department, cutoff.start, search);
      return new Response(new Uint8Array(pdf), {
        headers: {
          'Content-Type': 'application/pdf',
          'Content-Disposition': `attachment; filename="${scheduleFileName(selectedDepartment.name)}"`,
          'Cache-Control': 'private, no-store, max-age=0',
          'Referrer-Policy': 'no-referrer',
        },
      });
    }
    return new Response(
      renderPrintSchedule(
        data,
        department,
        cutoff.start,
        search,
        request.headers.get('x-nonce') || '',
      ),
      {
        headers: {
          'Content-Type': 'text/html; charset=utf-8',
          'Cache-Control': 'private, no-store, max-age=0',
          'Referrer-Policy': 'no-referrer',
        },
      },
    );
  } catch {
    return new Response(
      'The schedule preview could not be loaded. Return to schedules and try again.',
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
