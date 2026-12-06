-- =====================================================================
-- V23: "Vacancy replacing / filled by" (VACANCY_LINKS) is a permission an administrator grants per user or role.
-- Nobody else gets it automatically; administrators already can, and their stored set is completed
-- so they still match the Administrator preset.
-- =====================================================================
UPDATE app_users SET permissions = permissions || ',VACANCY_LINKS'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' AND (',' || permissions || ',') NOT LIKE '%,VACANCY_LINKS,%';

UPDATE roles SET permissions = permissions || ',VACANCY_LINKS'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' AND (',' || permissions || ',') NOT LIKE '%,VACANCY_LINKS,%';
