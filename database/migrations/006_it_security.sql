CREATE TABLE users_with_it(id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('admin','employee','concierge','monitor','it')), employee_id TEXT UNIQUE REFERENCES employees(id), name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, must_change INTEGER NOT NULL DEFAULT 0);
INSERT INTO users_with_it SELECT * FROM users;
DROP TABLE users;
ALTER TABLE users_with_it RENAME TO users;
UPDATE users SET must_change=0 WHERE role<>'it';
