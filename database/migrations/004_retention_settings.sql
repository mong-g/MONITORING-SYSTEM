INSERT OR IGNORE INTO system_settings VALUES('retention_enabled','0');
INSERT OR IGNORE INTO system_settings VALUES('retention_months','3');
INSERT OR IGNORE INTO system_settings VALUES('retention_threshold_percent','80');
INSERT OR IGNORE INTO system_settings VALUES('storage_budget_bytes','1000000000');
CREATE INDEX IF NOT EXISTS schedules_retention ON schedules(ends_at,work_date,id);
