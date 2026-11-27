import { randomBytes, randomUUID } from 'node:crypto';
import { one, run, tokenHash, verifyPassword, hashPassword, transaction } from './db.ts';
import { AppError } from './service.ts';
const WINDOW_MS = 15 * 60000;
async function checkAttempts(key: string, now: number) {
  const attempt = await one('SELECT * FROM login_attempts WHERE key=?', key);
  if (attempt && attempt.reset_at > now && attempt.attempts >= 6)
    throw new AppError('Too many attempts. Try again in 15 minutes.', 429);
  return attempt;
}
async function failedAttempt(key: string, now: number, attempt: any) {
  await run(
    'INSERT INTO login_attempts VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET attempts=excluded.attempts,reset_at=excluded.reset_at',
    key,
    attempt && attempt.reset_at > now ? attempt.attempts + 1 : 1,
    attempt && attempt.reset_at > now ? attempt.reset_at : now + WINDOW_MS,
  );
}
async function securityAudit(userId: string, action: string) {
  await run(
    'INSERT INTO audit_logs VALUES(?,?,?,?,?,?,?,?)',
    randomUUID(),
    userId,
    action,
    userId,
    null,
    null,
    '',
    new Date().toISOString(),
  );
}
async function createSession(userId: string, now: number) {
  const token = randomBytes(32).toString('base64url');
  await run(
    'INSERT INTO sessions VALUES(?,?,?)',
    tokenHash(token),
    userId,
    new Date(now + 8 * 3600000).toISOString(),
  );
  return token;
}
export async function sessionUser(token: string, now = new Date()) {
  if (!/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  return (
    (await one(
      'SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN employees e ON e.id=u.employee_id WHERE s.token_hash=? AND s.expires_at>? AND u.active=1 AND (u.employee_id IS NULL OR e.active=1)',
      tokenHash(token),
      now.toISOString(),
    )) || null
  );
}
export async function login(email: unknown, password: unknown, now = Date.now()) {
  if (
    typeof email !== 'string' ||
    typeof password !== 'string' ||
    !email.trim() ||
    !password ||
    email.length > 200 ||
    password.length > 256
  )
    throw new AppError('Enter valid sign-in details.');
  const result = await transaction(async () => {
    await run('DELETE FROM login_attempts WHERE reset_at<=?', now);
    const key = tokenHash(email.trim().toLowerCase()),
      attempt = await checkAttempts(key, now);
    const user = await one(
      'SELECT u.* FROM users u LEFT JOIN employees e ON e.id=u.employee_id WHERE lower(u.email)=lower(?) AND u.active=1 AND (u.employee_id IS NULL OR e.active=1)',
      email.trim(),
    );
    const valid = verifyPassword(
      password,
      user?.password_hash || '00000000000000000000000000000000:' + '00'.repeat(64),
    );
    if (!user || !valid) {
      await failedAttempt(key, now, attempt);
      return new AppError('Email or password is incorrect.', 401);
    }
    await run('DELETE FROM login_attempts WHERE key=?', key);
    await run('DELETE FROM sessions WHERE expires_at<=?', new Date(now).toISOString());
    const token = await createSession(user.id, now);
    await securityAudit(user.id, 'account.signed_in');
    return { token, user };
  });
  if (result instanceof AppError) throw result;
  return result;
}
export async function changePassword(
  userId: string,
  currentPassword: unknown,
  password: unknown,
  now = Date.now(),
) {
  if (typeof password !== 'string' || password.trim().length < 12 || password.length > 128)
    throw new AppError('Use a password between 12 and 128 characters.');
  const result = await transaction(async () => {
    const key = tokenHash('password:' + userId),
      attempt = await checkAttempts(key, now);
    const user = await one('SELECT * FROM users WHERE id=? AND active=1', userId);
    if (!user) throw new AppError('Please sign in to continue.', 401);
    if (
      typeof currentPassword !== 'string' ||
      currentPassword.length > 256 ||
      !verifyPassword(currentPassword, user.password_hash)
    ) {
      await failedAttempt(key, now, attempt);
      return new AppError('Current password is incorrect.');
    }
    if (verifyPassword(password, user.password_hash))
      throw new AppError('Choose a different password.');
    await run(
      'UPDATE users SET password_hash=?,must_change=0 WHERE id=?',
      hashPassword(password),
      userId,
    );
    await run('DELETE FROM sessions WHERE user_id=?', userId);
    await run('DELETE FROM login_attempts WHERE key=?', key);
    const token = await createSession(userId, now);
    await securityAudit(userId, 'account.password_changed');
    return token;
  });
  if (result instanceof AppError) throw result;
  return result;
}
