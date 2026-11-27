-- PostgreSQL / Supabase migration reference for the next hosting stage.
-- NOT used by the runnable SQLite server. Apply only to an empty Supabase project.
-- Supabase Auth owns passwords and sessions in this deployment model.
-- This reference conservatively treats OFF as a full-day exclusion. Port and
-- validate the work-date OFF rule in 003_day_off_work_dates.sql before using
-- this reference with the department roster in a hosted implementation.
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE TABLE public.roles (name text PRIMARY KEY CHECK(name IN ('admin','employee','concierge')));
INSERT INTO public.roles VALUES ('admin'),('employee'),('concierge');
CREATE TABLE public.departments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text UNIQUE NOT NULL,
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.employees (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text UNIQUE NOT NULL,
  first_name text NOT NULL, last_name text NOT NULL,
  department_id uuid NOT NULL REFERENCES public.departments, position text NOT NULL,
  email text UNIQUE NOT NULL, contact text NOT NULL DEFAULT '', hired_on date NOT NULL,
  active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users ON DELETE CASCADE,
  role text NOT NULL REFERENCES public.roles, employee_id uuid UNIQUE REFERENCES public.employees,
  name text NOT NULL, active boolean NOT NULL DEFAULT true
);
CREATE FUNCTION public.staff_role() RETURNS text LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = '' AS $$ SELECT role FROM public.profiles WHERE id=auth.uid() AND active $$;
CREATE FUNCTION public.staff_employee() RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = '' AS $$ SELECT employee_id FROM public.profiles WHERE id=auth.uid() AND active $$;
REVOKE ALL ON FUNCTION public.staff_role(),public.staff_employee() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.staff_role(),public.staff_employee() TO authenticated;
CREATE TABLE public.shift_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
  start_time time NOT NULL, end_time time NOT NULL, break_minutes integer NOT NULL DEFAULT 60 CHECK(break_minutes>=0)
);
CREATE TABLE public.schedules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid NOT NULL REFERENCES public.employees,
  work_date date NOT NULL, name text NOT NULL, starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
  break_minutes integer NOT NULL DEFAULT 60 CHECK(break_minutes>=0),
  type text NOT NULL CHECK(type IN('work','holiday','day_off')),
  state text NOT NULL CHECK(state IN('draft','published','cancelled')),
  remarks text NOT NULL DEFAULT '', created_by uuid NOT NULL REFERENCES public.profiles,
  updated_at timestamptz NOT NULL DEFAULT now(), CHECK(ends_at>starts_at),
  EXCLUDE USING gist (employee_id WITH =,tstzrange(starts_at,ends_at,'[)') WITH &&) WHERE (state<>'cancelled')
);
CREATE INDEX schedules_date_employee ON public.schedules(work_date,employee_id);
CREATE TABLE public.attendance_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), schedule_id uuid UNIQUE NOT NULL REFERENCES public.schedules,
  employee_id uuid NOT NULL REFERENCES public.employees, time_in timestamptz, time_out timestamptz,
  confirmation text CHECK(confirmation IN('present','absent')),
  source text NOT NULL CHECK(source IN('self','admin')), verified_by uuid REFERENCES public.profiles,
  verified_at timestamptz, remarks text NOT NULL DEFAULT '',
  scheduled_start timestamptz NOT NULL, scheduled_end timestamptz NOT NULL,
  CHECK(time_out IS NULL OR (time_in IS NOT NULL AND time_out>=time_in))
);
CREATE TABLE public.attendance_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), attendance_id uuid NOT NULL REFERENCES public.attendance_records,
  actor_id uuid NOT NULL REFERENCES public.profiles, before_value jsonb, after_value jsonb,
  reason text NOT NULL CHECK(length(trim(reason))>0), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.leave_types(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text UNIQUE NOT NULL,active boolean NOT NULL DEFAULT true);
CREATE TABLE public.leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), employee_id uuid NOT NULL REFERENCES public.employees,
  type_id uuid NOT NULL REFERENCES public.leave_types, starts_on date NOT NULL, ends_on date NOT NULL,
  reason text NOT NULL, status text NOT NULL CHECK(status IN('pending','approved','rejected','cancelled')),
  submitted_at timestamptz NOT NULL DEFAULT now(), reviewed_by uuid REFERENCES public.profiles,
  reviewed_at timestamptz, review_note text NOT NULL DEFAULT '', CHECK(ends_on>=starts_on),
  EXCLUDE USING gist (employee_id WITH =,daterange(starts_on,ends_on,'[]') WITH &&) WHERE (status IN('pending','approved'))
);
CREATE INDEX leave_employee_dates ON public.leave_requests(employee_id,starts_on,ends_on,status);
CREATE TABLE public.leave_attachments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), leave_id uuid NOT NULL REFERENCES public.leave_requests,
  private_storage_key text NOT NULL, content_type text NOT NULL, size_bytes integer NOT NULL CHECK(size_bytes>0)
);
CREATE TABLE public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), recipient_id uuid NOT NULL REFERENCES public.profiles,
  title text NOT NULL, body text NOT NULL, read_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles,
  action text NOT NULL, target_id uuid NOT NULL, before_value jsonb, after_value jsonb,
  reason text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.holidays(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),work_date date NOT NULL,name text NOT NULL);
CREATE TABLE public.system_settings(key text PRIMARY KEY,value jsonb NOT NULL);
CREATE TABLE public.department_rosters(department_id uuid PRIMARY KEY REFERENCES public.departments,title text NOT NULL DEFAULT '',copy_label text NOT NULL DEFAULT 'ONYX CASINO COPY',notes text NOT NULL DEFAULT '',updated_by uuid NOT NULL REFERENCES public.profiles,updated_at timestamptz NOT NULL DEFAULT now());
INSERT INTO public.system_settings VALUES ('grace_minutes','5');
CREATE FUNCTION public.immutable_audit() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'Audit records are immutable'; END $$;
CREATE TRIGGER immutable_audit BEFORE UPDATE OR DELETE ON public.audit_logs FOR EACH ROW EXECUTE FUNCTION public.immutable_audit();

-- Fail closed: no concierge access to raw tables containing private information.
-- A whitelisted backend availability endpoint must replace the SQLite snapshot
-- before this schema is connected to the UI. Never expose a service key to the client.
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['roles','departments','employees','profiles','shift_templates','schedules','attendance_records','attendance_adjustments','leave_types','leave_requests','leave_attachments','notifications','audit_logs','holidays','system_settings','department_rosters'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated',t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated',t);
    EXECUTE format('CREATE POLICY admin_read ON public.%I FOR SELECT TO authenticated USING (public.staff_role()=''admin'')',t);
  END LOOP;
END $$;
CREATE POLICY own_profile ON public.profiles FOR SELECT TO authenticated USING(id=auth.uid());
CREATE POLICY own_employee ON public.employees FOR SELECT TO authenticated USING(id=public.staff_employee());
CREATE POLICY directory_departments ON public.departments FOR SELECT TO authenticated USING(public.staff_role() IS NOT NULL);
CREATE POLICY own_published_schedule ON public.schedules FOR SELECT TO authenticated USING(employee_id=public.staff_employee() AND state='published');
CREATE POLICY own_attendance ON public.attendance_records FOR SELECT TO authenticated USING(employee_id=public.staff_employee());
CREATE POLICY own_leave ON public.leave_requests FOR SELECT TO authenticated USING(employee_id=public.staff_employee());
CREATE POLICY own_notification ON public.notifications FOR SELECT TO authenticated USING(recipient_id=auth.uid());
CREATE POLICY available_leave_types ON public.leave_types FOR SELECT TO authenticated USING(public.staff_role() IN('admin','employee'));
-- All writes deliberately denied to browser roles. Implement transactional,
-- authorized server mutations and test them before enabling production writes.
COMMIT;
