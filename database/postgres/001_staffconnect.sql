-- Runnable Neon/PostgreSQL schema. Apply through npm run db:migrate, not at request time.
CREATE TABLE departments(id TEXT PRIMARY KEY, name TEXT NOT NULL, active SMALLINT NOT NULL DEFAULT 1 CHECK(active IN(0,1)));
CREATE UNIQUE INDEX departments_name_unique ON departments(lower(name));
CREATE TABLE employees(id TEXT PRIMARY KEY, code TEXT NOT NULL, first_name TEXT NOT NULL, last_name TEXT NOT NULL, department_id TEXT NOT NULL REFERENCES departments(id), position TEXT NOT NULL, email TEXT NOT NULL, contact TEXT NOT NULL DEFAULT '', hired_on DATE NOT NULL, active SMALLINT NOT NULL DEFAULT 1 CHECK(active IN(0,1)), created_at TIMESTAMPTZ NOT NULL);
CREATE UNIQUE INDEX employees_code_unique ON employees(lower(code));
CREATE UNIQUE INDEX employees_email_unique ON employees(lower(email));
CREATE TABLE users(id TEXT PRIMARY KEY, email TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN('admin','employee','concierge')), employee_id TEXT UNIQUE REFERENCES employees(id), name TEXT NOT NULL, active SMALLINT NOT NULL DEFAULT 1 CHECK(active IN(0,1)), must_change SMALLINT NOT NULL DEFAULT 0 CHECK(must_change IN(0,1)));
CREATE UNIQUE INDEX users_email_unique ON users(lower(email));
CREATE TABLE sessions(token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), expires_at TIMESTAMPTZ NOT NULL);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE TABLE shift_templates(id TEXT PRIMARY KEY, name TEXT NOT NULL, start_time TEXT NOT NULL, end_time TEXT NOT NULL, break_minutes INTEGER NOT NULL DEFAULT 60);
CREATE TABLE schedules(id TEXT PRIMARY KEY, employee_id TEXT NOT NULL REFERENCES employees(id), work_date DATE NOT NULL, name TEXT NOT NULL, starts_at TIMESTAMPTZ NOT NULL, ends_at TIMESTAMPTZ NOT NULL CHECK(ends_at>starts_at), break_minutes INTEGER NOT NULL DEFAULT 60 CHECK(break_minutes>=0), type TEXT NOT NULL CHECK(type IN('work','day_off','holiday')), state TEXT NOT NULL CHECK(state IN('draft','published','cancelled')), remarks TEXT NOT NULL DEFAULT '', created_by TEXT NOT NULL REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL);
CREATE INDEX schedules_employee_date ON schedules(employee_id,work_date);
CREATE INDEX schedules_retention ON schedules(ends_at,work_date,id);
CREATE FUNCTION prevent_schedule_overlap() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.state<>'cancelled' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(NEW.employee_id, 21997));
    IF EXISTS(SELECT 1 FROM schedules s WHERE s.id<>NEW.id AND s.employee_id=NEW.employee_id AND s.state<>'cancelled' AND (
      ((s.type='day_off' OR NEW.type='day_off') AND s.work_date=NEW.work_date)
      OR (s.type<>'day_off' AND NEW.type<>'day_off' AND s.starts_at<NEW.ends_at AND s.ends_at>NEW.starts_at)
    )) THEN RAISE EXCEPTION 'Schedule overlaps an existing assignment.' USING ERRCODE='23514'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prevent_schedule_overlap_write BEFORE INSERT OR UPDATE ON schedules FOR EACH ROW EXECUTE FUNCTION prevent_schedule_overlap();
CREATE TABLE attendance_records(id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL UNIQUE REFERENCES schedules(id), employee_id TEXT NOT NULL REFERENCES employees(id), time_in TIMESTAMPTZ, time_out TIMESTAMPTZ, confirmation TEXT CHECK(confirmation IN('present','absent')), source TEXT NOT NULL CHECK(source IN('self','admin')), verified_by TEXT REFERENCES users(id), verified_at TIMESTAMPTZ, remarks TEXT NOT NULL DEFAULT '', scheduled_start TIMESTAMPTZ NOT NULL, scheduled_end TIMESTAMPTZ NOT NULL, CHECK(time_out IS NULL OR (time_in IS NOT NULL AND time_out>=time_in)));
CREATE TABLE leave_types(id TEXT PRIMARY KEY, name TEXT NOT NULL UNIQUE, active SMALLINT NOT NULL DEFAULT 1);
CREATE TABLE leave_requests(id TEXT PRIMARY KEY, employee_id TEXT NOT NULL REFERENCES employees(id), type_id TEXT NOT NULL REFERENCES leave_types(id), starts_on DATE NOT NULL, ends_on DATE NOT NULL CHECK(ends_on>=starts_on), reason TEXT NOT NULL, status TEXT NOT NULL CHECK(status IN('pending','approved','rejected','cancelled')), submitted_at TIMESTAMPTZ NOT NULL, reviewed_by TEXT REFERENCES users(id), reviewed_at TIMESTAMPTZ, review_note TEXT NOT NULL DEFAULT '');
CREATE INDEX leave_employee_dates ON leave_requests(employee_id,starts_on,ends_on,status);
CREATE TABLE audit_logs(id TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id), action TEXT NOT NULL, target_id TEXT NOT NULL, before_value TEXT, after_value TEXT, reason TEXT NOT NULL DEFAULT '', created_at TIMESTAMPTZ NOT NULL);
CREATE INDEX audit_created ON audit_logs(created_at DESC);
CREATE FUNCTION immutable_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Audit records are immutable.'; END $$;
CREATE TRIGGER audit_no_update BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION immutable_audit();
CREATE TABLE system_settings(key TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO system_settings VALUES('grace_minutes','5');
CREATE TABLE login_attempts(key TEXT PRIMARY KEY, attempts INTEGER NOT NULL, reset_at BIGINT NOT NULL);
CREATE INDEX login_attempts_expiry ON login_attempts(reset_at);
CREATE TABLE department_rosters(department_id TEXT PRIMARY KEY REFERENCES departments(id), title TEXT NOT NULL DEFAULT '', copy_label TEXT NOT NULL DEFAULT 'ONYX CASINO COPY', notes TEXT NOT NULL DEFAULT '', updated_by TEXT NOT NULL REFERENCES users(id), updated_at TIMESTAMPTZ NOT NULL);
-- Cleanup is opt-in; existing imported records remain untouched until enabled.
INSERT INTO system_settings VALUES('retention_enabled','0'),('retention_months','3'),('retention_threshold_percent','80'),('storage_budget_bytes','1000000000');
