import { currentUser } from '@/lib/auth';
import { snapshot } from '@/lib/service';
import { companyCutoff } from '@/lib/roster';
import { renderPrintSchedule } from '@/lib/print-schedule';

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
    if (!data.departments.some((d: Record<string, unknown>) => d.id === department))
      return new Response('Department not found.', { status: 404 });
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
