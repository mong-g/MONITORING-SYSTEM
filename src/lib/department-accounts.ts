import { randomBytes, randomUUID } from 'node:crypto';
import { one, run, transaction, hashPassword } from './db.ts';
import { initializeDefaults } from './bootstrap.ts';

export const DEPARTMENT_ACCOUNTS = [
  { email: 'admin@onyx', name: 'ADMIN', role: 'admin' },
  { email: 'concierge@onyx', name: 'CONCIERGE', role: 'concierge' },
  { email: 'it@onyx', name: 'IT', role: 'it' },
  { email: 'bar@onyx', name: 'BAR', role: 'monitor' },
  { email: 'housekeeping@onyx', name: 'HOUSEKEEPING', role: 'monitor' },
  { email: 'maintenance@onyx', name: 'MAINTENANCE', role: 'monitor' },
  { email: 'slotmachine@onyx', name: 'SLOT MACHINE TECHNICIAN', role: 'monitor' },
  { email: 'canteen@onyx', name: 'CANTEEN', role: 'monitor' },
  { email: 'treasury@onyx', name: 'TREASURY', role: 'monitor' },
  { email: 'marketing@onyx', name: 'MARKETING', role: 'admin' },
] as const;

export type AccountCredential = { email: string; name: string; role: string; password: string };

// No password resets or privilege changes for existing accounts. Delivery is private,
// before commit; a failed delivery rolls back account creation.
export async function provisionDepartmentAccounts(
  deliver: (credentials: AccountCredential[]) => Promise<void>,
  options: { pendingMonitors?: boolean } = {},
) {
  return transaction(async () => {
    await initializeDefaults();
    const credentials: AccountCredential[] = [];
    const existing: string[] = [];
    for (const account of DEPARTMENT_ACCOUNTS) {
      const found = await one(
        'SELECT id,email,role,active FROM users WHERE lower(email)=lower(?) OR (role=? AND lower(name)=lower(?)) ORDER BY CASE WHEN lower(email)=lower(?) THEN 0 ELSE 1 END LIMIT 1',
        account.email,
        account.role,
        account.name,
        account.email,
      );
      if (found) {
        if (
          found.role !== account.role ||
          (!found.active && !(options.pendingMonitors && account.role === 'monitor'))
        )
          throw new Error(
            'An existing department login has a different role or is deactivated. No accounts were changed.',
          );
        existing.push(found.email);
        continue;
      }
      const password = randomBytes(24).toString('base64url');
      await run(
        'INSERT INTO users(id,email,password_hash,role,employee_id,name,active,must_change) VALUES(?,?,?,?,?,?,?,?)',
        randomUUID(),
        account.email,
        hashPassword(password),
        account.role,
        null,
        account.name,
        options.pendingMonitors && account.role === 'monitor' ? 0 : 1,
        account.role === 'it' ? 1 : 0,
      );
      credentials.push({ ...account, password });
    }
    const administrator = await one(
      "SELECT id FROM users WHERE role='admin' AND active=1 ORDER BY id LIMIT 1",
    );
    for (const account of credentials) {
      const created = await one('SELECT id FROM users WHERE email=?', account.email);
      await run(
        'INSERT INTO audit_logs VALUES(?,?,?,?,?,?,?,?)',
        randomUUID(),
        administrator.id,
        'account.provisioned',
        created.id,
        null,
        JSON.stringify({ role: account.role }),
        'Department access setup',
        new Date().toISOString(),
      );
    }
    await deliver(credentials);
    return { created: credentials.map(({ email, role }) => ({ email, role })), existing };
  });
}
