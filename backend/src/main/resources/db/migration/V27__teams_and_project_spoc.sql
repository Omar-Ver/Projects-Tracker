-- The team a vacant position belongs to (like an employee's team), so people and positions can be grouped and filtered by team.
ALTER TABLE vacant_positions ADD COLUMN team VARCHAR(100);
-- A project can have its SPOC before it has any PO (new POs on the project start with it).
ALTER TABLE projects ADD COLUMN spoc_name VARCHAR(150);
ALTER TABLE projects ADD COLUMN spoc_email VARCHAR(200);

-- New permissions, granted per user or role by an administrator; administrators' stored sets are completed
-- so they still match the Administrator preset:
--   TEAMS            set or change the team of employees and vacant positions
--   PROJECT_SPOC     set or change a project's SPOC
--   HIRE_WITHOUT_PO  onboard someone into a vacant position that has no PO yet
UPDATE app_users SET permissions = permissions || ',TEAMS,PROJECT_SPOC,HIRE_WITHOUT_PO'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' AND (',' || permissions || ',') NOT LIKE '%,TEAMS,%';
UPDATE roles SET permissions = permissions || ',TEAMS,PROJECT_SPOC,HIRE_WITHOUT_PO'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' AND (',' || permissions || ',') NOT LIKE '%,TEAMS,%';
