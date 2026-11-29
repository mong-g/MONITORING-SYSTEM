CREATE TABLE IF NOT EXISTS employee_deletions (
  employee_id TEXT PRIMARY KEY REFERENCES employees(id),
  deleted_by TEXT NOT NULL REFERENCES users(id),
  deleted_at TEXT NOT NULL
);
