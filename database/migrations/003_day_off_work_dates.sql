-- OFF reserves a work date, while the previous date's night shift may finish.
DROP TRIGGER IF EXISTS prevent_schedule_overlap_insert;
DROP TRIGGER IF EXISTS prevent_schedule_overlap_update;
CREATE TRIGGER prevent_schedule_overlap_insert BEFORE INSERT ON schedules
WHEN NEW.state<>'cancelled' BEGIN
  SELECT RAISE(ABORT,'Schedule overlaps an existing assignment.') WHERE EXISTS(
    SELECT 1 FROM schedules s WHERE s.id<>NEW.id AND s.employee_id=NEW.employee_id AND s.state<>'cancelled' AND (
      ((s.type='day_off' OR NEW.type='day_off') AND s.work_date=NEW.work_date)
      OR (s.type<>'day_off' AND NEW.type<>'day_off' AND s.starts_at<NEW.ends_at AND s.ends_at>NEW.starts_at)
    )
  );
END;
CREATE TRIGGER prevent_schedule_overlap_update BEFORE UPDATE ON schedules
WHEN NEW.state<>'cancelled' BEGIN
  SELECT RAISE(ABORT,'Schedule overlaps an existing assignment.') WHERE EXISTS(
    SELECT 1 FROM schedules s WHERE s.id<>NEW.id AND s.employee_id=NEW.employee_id AND s.state<>'cancelled' AND (
      ((s.type='day_off' OR NEW.type='day_off') AND s.work_date=NEW.work_date)
      OR (s.type<>'day_off' AND NEW.type<>'day_off' AND s.starts_at<NEW.ends_at AND s.ends_at>NEW.starts_at)
    )
  );
END;
