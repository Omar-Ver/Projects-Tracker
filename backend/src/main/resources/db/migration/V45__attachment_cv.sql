-- The person's caliber CV among their files: at most one per person (kept so by the app), listed first.
ALTER TABLE employee_attachments ADD COLUMN is_cv BOOLEAN NOT NULL DEFAULT FALSE;
