-- The Files card on profiles gets its own view permission, off unless ticked. Whoever may already attach files keeps
-- seeing them; everyone else stops seeing it until an admin ticks "Files & CVs on profiles" for them or their role.
UPDATE app_users SET permissions = permissions || ',SEE_FILES'
 WHERE permissions IS NOT NULL AND (',' || permissions || ',') LIKE '%,EMPLOYEE_FILES,%' AND (',' || permissions || ',') NOT LIKE '%,SEE_FILES,%';
UPDATE roles SET permissions = permissions || ',SEE_FILES'
 WHERE permissions IS NOT NULL AND (',' || permissions || ',') LIKE '%,EMPLOYEE_FILES,%' AND (',' || permissions || ',') NOT LIKE '%,SEE_FILES,%';
