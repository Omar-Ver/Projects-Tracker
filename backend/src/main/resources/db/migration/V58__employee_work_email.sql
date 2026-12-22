-- Work e-mail: the company address given once someone joins, added by whoever handles contact details.
-- Stored as typed plus a normalized copy (lower case, trimmed) that must be unique across all employees.
ALTER TABLE employees ADD COLUMN work_email VARCHAR(255);
ALTER TABLE employees ADD COLUMN work_email_normalized VARCHAR(255);
CREATE UNIQUE INDEX ux_employees_work_email ON employees (work_email_normalized);
