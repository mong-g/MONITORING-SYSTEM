import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { currentUser, login, changePassword, COOKIE, cookieOptions } from '@/lib/auth';
import { run, tokenHash } from '@/lib/db';
import { AppError, mutate, snapshot, requireRole } from '@/lib/service';
import { storageStatus } from '@/lib/retention';
import { readJsonRequest } from '@/lib/request-security';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;
export async function GET(
  req: NextRequest,
  context: {
    params: Promise<{
      path: string[];
    }>;
  },
) {
  try {
    const path = (await context.params).path.join('/'),
      user = await currentUser();
    if (!user) throw new AppError('Please sign in to continue.', 401);
    if (path === 'data')
      return NextResponse.json(
        await snapshot(user, req.nextUrl.searchParams.get('date') || undefined),
        {
          headers: { 'Cache-Control': 'no-store' },
        },
      );
    if (path === 'storage') {
      requireRole(user, 'admin', 'concierge');
      return NextResponse.json(await storageStatus(), { headers: { 'Cache-Control': 'no-store' } });
    }
    throw new AppError('Endpoint not found.', 404);
  } catch (e) {
    return errorResponse(e);
  }
}
export async function POST(
  req: NextRequest,
  context: {
    params: Promise<{
      path: string[];
    }>;
  },
) {
  try {
    const data = await readJsonRequest(req);
    const path = (await context.params).path.join('/');
    if (path === 'auth/login') {
      const { token, user } = await login(data.email, data.password);
      const response = NextResponse.json({ redirect: `/${user.role}/dashboard` });
      response.cookies.set(COOKIE, token, cookieOptions);
      return response;
    }
    const user = await currentUser();
    if (!user) throw new AppError('Please sign in to continue.', 401);
    if (path === 'auth/logout') {
      const token = (await cookies()).get(COOKIE)?.value;
      if (token) await run('DELETE FROM sessions WHERE token_hash=?', tokenHash(token));
      const response = NextResponse.json({ message: 'Signed out.' });
      response.cookies.set(COOKIE, '', { ...cookieOptions, maxAge: 0 });
      return response;
    }
    if (path === 'auth/password') {
      const token = await changePassword(user.id, data.current_password, data.password);
      const response = NextResponse.json({
        message: 'Password updated. Other sessions have been revoked.',
      });
      response.cookies.set(COOKIE, token, cookieOptions);
      return response;
    }
    if (path === 'action')
      return NextResponse.json(await mutate(user, data.action, data.data ?? {}));
    throw new AppError('Endpoint not found.', 404);
  } catch (e) {
    return errorResponse(e);
  }
}
function errorResponse(e: unknown) {
  const code = e && typeof e === 'object' && 'code' in e ? String(e.code) : '';
  if (
    [
      '40001',
      '40P01',
      '53300',
      '57P01',
      '57014',
      'ECONNREFUSED',
      'ECONNRESET',
      'ETIMEDOUT',
    ].includes(code)
  )
    return NextResponse.json(
      { error: 'The database is busy. Please try again shortly.' },
      { status: 503 },
    );
  if (e instanceof AppError) return NextResponse.json({ error: e.message }, { status: e.status });
  if (
    e instanceof Error &&
    (/UNIQUE constraint|overlap|CHECK constraint|FOREIGN KEY/.test(e.message) ||
      ['23505', '23503', '23514'].includes(code))
  )
    return NextResponse.json(
      {
        error:
          code === '23505' || /UNIQUE/.test(e.message)
            ? 'This employee ID, email, or name is already in use.'
            : /overlap/.test(e.message)
              ? 'This shift overlaps another assignment.'
              : 'The submitted record conflicts with an existing record.',
      },
      { status: 409 },
    );
  console.error('StaffConnect request failed:', e instanceof Error ? e.message : 'Unknown error');
  return NextResponse.json(
    { error: 'The request could not be completed. Please refresh and try again.' },
    { status: 500 },
  );
}
