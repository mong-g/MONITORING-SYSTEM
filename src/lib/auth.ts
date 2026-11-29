import { cookies } from 'next/headers';
import { sessionUser } from './accounts.ts';
export { login, changePassword } from './accounts.ts';
export const COOKIE = 'onyx_session';
export const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict' as const,
  secure: Boolean(process.env.VERCEL) || process.env.COOKIE_SECURE === 'true',
  path: '/',
  maxAge: 8 * 60 * 60,
};
export async function currentUser() {
  return await sessionUser((await cookies()).get(COOKIE)?.value || '');
}
