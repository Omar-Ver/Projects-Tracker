-- =====================================================================
-- V18: the "Employees" change permission (EMPLOYEES) becomes five that can be given separately:
--   EMPLOYEES_ADD (add new candidates), EMPLOYEES_FILL (fill vacant positions), EMPLOYEES_EDIT (edit profiles),
--   EMPLOYEES_RESIGN (resignations & renewals), EMPLOYEES_MOVE (re-allocate).
-- Everyone who had it gets all five. The list is padded with commas so SEE_EMPLOYEES is never touched.
-- =====================================================================
UPDATE app_users
   SET permissions = TRIM(BOTH ',' FROM REPLACE(',' || permissions || ',', ',EMPLOYEES,',
                     ',EMPLOYEES_ADD,EMPLOYEES_EDIT,EMPLOYEES_FILL,EMPLOYEES_MOVE,EMPLOYEES_RESIGN,'))
 WHERE ',' || permissions || ',' LIKE '%,EMPLOYEES,%';

UPDATE roles
   SET permissions = TRIM(BOTH ',' FROM REPLACE(',' || permissions || ',', ',EMPLOYEES,',
                     ',EMPLOYEES_ADD,EMPLOYEES_EDIT,EMPLOYEES_FILL,EMPLOYEES_MOVE,EMPLOYEES_RESIGN,'))
 WHERE ',' || permissions || ',' LIKE '%,EMPLOYEES,%';
