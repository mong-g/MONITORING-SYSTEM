-- Executed once, with foreign keys disabled outside the migration transaction.
-- Preserve IDs so every existing session, schedule and audit reference stays valid.
CREATE TABLE users_with_monitor(id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('admin','employee','concierge','monitor')), employee_id TEXT UNIQUE REFERENCES employees(id), name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 0);
INSERT INTO users_with_monitor SELECT * FROM users;
DROP TABLE users;
ALTER TABLE users_with_monitor RENAME TO users;
