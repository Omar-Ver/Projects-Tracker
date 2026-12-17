-- A salary change scheduled on someone's profile: a new amount (or a percentage) from a chosen month, applied by the
-- daily job on that date like the yearly increases. target_salary: the exact new salary when one was entered.
ALTER TABLE salary_changes ADD COLUMN target_salary NUMERIC(14,2);
ALTER TABLE salary_changes ADD COLUMN note VARCHAR(300);
