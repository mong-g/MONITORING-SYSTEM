CREATE TABLE IF NOT EXISTS department_rosters (
  department_id TEXT PRIMARY KEY REFERENCES departments(id),
  title TEXT NOT NULL DEFAULT '',
  copy_label TEXT NOT NULL DEFAULT 'ONYX CASINO COPY',
  notes TEXT NOT NULL DEFAULT '',
  updated_by TEXT NOT NULL REFERENCES users(id),
  updated_at TEXT NOT NULL
);
