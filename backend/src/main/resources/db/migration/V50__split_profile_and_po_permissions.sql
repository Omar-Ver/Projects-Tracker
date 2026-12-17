-- =====================================================================
-- V50: two broad change permissions become many that can be given separately:
--   EMPLOYEES_EDIT ("Edit employee profiles") -> each group of profile fields, bulk edit, files, past PO work, rewards:
--     EDIT_NAME_ID, EDIT_CONTACTS, EDIT_HR, EDIT_SKILLS, EDIT_SALARY, EDIT_BUDGET, BULK_EDIT, EMPLOYEE_FILES,
--     PAST_PO_WORK, REWARDS_EDIT
--   POS ("POs & Vacancies") -> PO_EDIT, PO_LINES, PO_PRICES, POSITIONS, POSITION_PO, SPOC_DIRECTORY
-- Everyone (users and roles) who had one gets all its parts, so nobody loses anything. The list is padded with
-- commas so SEE_POS, SEE_EMPLOYEES and the like are never touched.
-- =====================================================================
ALTER TABLE app_users ALTER COLUMN permissions SET DATA TYPE VARCHAR(4000);
ALTER TABLE roles ALTER COLUMN permissions SET DATA TYPE VARCHAR(4000);

UPDATE app_users
   SET permissions = TRIM(BOTH ',' FROM REPLACE(',' || permissions || ',', ',EMPLOYEES_EDIT,',
                     ',BULK_EDIT,EDIT_BUDGET,EDIT_CONTACTS,EDIT_HR,EDIT_NAME_ID,EDIT_SALARY,EDIT_SKILLS,EMPLOYEE_FILES,PAST_PO_WORK,REWARDS_EDIT,'))
 WHERE ',' || permissions || ',' LIKE '%,EMPLOYEES_EDIT,%';
UPDATE roles
   SET permissions = TRIM(BOTH ',' FROM REPLACE(',' || permissions || ',', ',EMPLOYEES_EDIT,',
                     ',BULK_EDIT,EDIT_BUDGET,EDIT_CONTACTS,EDIT_HR,EDIT_NAME_ID,EDIT_SALARY,EDIT_SKILLS,EMPLOYEE_FILES,PAST_PO_WORK,REWARDS_EDIT,'))
 WHERE ',' || permissions || ',' LIKE '%,EMPLOYEES_EDIT,%';

UPDATE app_users
   SET permissions = TRIM(BOTH ',' FROM REPLACE(',' || permissions || ',', ',POS,',
                     ',PO_EDIT,PO_LINES,PO_PRICES,POSITIONS,POSITION_PO,SPOC_DIRECTORY,'))
 WHERE ',' || permissions || ',' LIKE '%,POS,%';
UPDATE roles
   SET permissions = TRIM(BOTH ',' FROM REPLACE(',' || permissions || ',', ',POS,',
                     ',PO_EDIT,PO_LINES,PO_PRICES,POSITIONS,POSITION_PO,SPOC_DIRECTORY,'))
 WHERE ',' || permissions || ',' LIKE '%,POS,%';
