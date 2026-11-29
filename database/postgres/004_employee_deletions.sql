CREATE TABLE employee_deletions (
  employee_id TEXT PRIMARY KEY REFERENCES employees(id),
  deleted_by TEXT NOT NULL REFERENCES users(id),
  deleted_at TIMESTAMPTZ NOT NULL
);
