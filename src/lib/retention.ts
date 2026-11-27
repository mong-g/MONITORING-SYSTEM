import { randomUUID } from 'node:crypto';
import { all, one, run, isPostgres } from './db.ts';
import { today, type Row } from './domain.ts';

export function retentionCutoff(now = new Date(), months = 3) {
  if (!Number.isInteger(months) || months < 3 || months > 120)
    throw new Error('Keep at least 3 calendar months of history.');
  const [year, month, day] = today(now).split('-').map(Number);
  const first = new Date(Date.UTC(year, month - 1 - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
export async function retentionPolicy() {
  const values = Object.fromEntries(
    (
      await all(
        "SELECT key,value FROM system_settings WHERE key IN('retention_enabled','retention_months','retention_threshold_percent','storage_budget_bytes')",
      )
    ).map((s) => [s.key, s.value]),
  );
  return {
    enabled: values.retention_enabled === '1',
    months: Number(values.retention_months || 3),
    threshold_percent: Number(values.retention_threshold_percent || 80),
    budget_bytes: Number(values.storage_budget_bytes || 1000000000),
  };
}
export async function databaseStorageBytes() {
  if (isPostgres())
    return Number((await one('SELECT pg_database_size(current_database()) bytes')).bytes);
  const pages = await one('PRAGMA page_count'),
    pageSize = await one('PRAGMA page_size');
  return Number(pages.page_count) * Number(pageSize.page_size);
}
export async function storageStatus() {
  const policy = await retentionPolicy(),
    bytes = await databaseStorageBytes();
  return {
    ...policy,
    bytes,
    percent: Math.round((bytes / policy.budget_bytes) * 1000) / 10,
    backend: isPostgres() ? 'PostgreSQL' : 'SQLite',
    cutoff: retentionCutoff(new Date(), policy.months),
  };
}
// Called only within schedule.save's transaction, after validation and before a new INSERT.
// Removing at most one oldest assignment per new assignment bounds destructive work.
export async function pruneForNewSchedule(user: Row, incomingId: string, now: Date) {
  const policy = await retentionPolicy();
  if (!policy.enabled) return null;
  if (
    !Number.isInteger(policy.threshold_percent) ||
    policy.threshold_percent < 50 ||
    policy.threshold_percent > 90 ||
    !Number.isFinite(policy.budget_bytes) ||
    policy.budget_bytes <= 0
  )
    throw new Error('Invalid retention storage settings.');
  if ((await databaseStorageBytes()) < (policy.budget_bytes * policy.threshold_percent) / 100)
    return null;
  const cutoff = retentionCutoff(now, policy.months);
  const oldest = await one(
    'SELECT s.id,s.work_date FROM schedules s WHERE s.id<>? AND s.ends_at<? AND NOT EXISTS(SELECT 1 FROM attendance_records a WHERE a.schedule_id=s.id AND a.time_in IS NOT NULL AND a.time_out IS NULL) ORDER BY s.ends_at,s.work_date,s.id LIMIT 1' +
      (isPostgres() ? ' FOR UPDATE OF s SKIP LOCKED' : ''),
    incomingId,
    new Date(cutoff + 'T00:00:00+08:00').toISOString(),
  );
  if (!oldest) return null;
  const attendance = await run('DELETE FROM attendance_records WHERE schedule_id=?', oldest.id);
  await run('DELETE FROM schedules WHERE id=?', oldest.id);
  await run(
    'INSERT INTO audit_logs VALUES(?,?,?,?,?,?,?,?)',
    randomUUID(),
    user.id,
    'schedule.retention_purged',
    oldest.id,
    null,
    JSON.stringify({
      work_date: oldest.work_date,
      attendance_records_removed: Number(attendance.changes),
      cutoff,
    }),
    'Oldest eligible completed schedule permanently removed during creation of a new assignment because the configured storage threshold was reached.',
    now.toISOString(),
  );
  return { id: oldest.id, work_date: oldest.work_date };
}
