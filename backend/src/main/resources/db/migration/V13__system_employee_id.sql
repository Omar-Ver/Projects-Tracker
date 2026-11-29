-- TRUE while an employee still has an ID the system made up (auto-generated or an import placeholder);
-- once they join, the app asks for their real HR code. Cleared when the ID is changed or kept on purpose.
ALTER TABLE employees ADD COLUMN system_employee_id BOOLEAN NOT NULL DEFAULT FALSE;
UPDATE employees SET system_employee_id = TRUE WHERE employee_id LIKE 'NEW-%' OR employee_id LIKE 'EMP-%';
