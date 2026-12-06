-- =====================================================================
-- V21: "Excel exports" (EXPORT_EXCEL) is a permission an administrator grants per user or role.
-- Nobody else gets it automatically; administrators already can, and their stored set is completed
-- so they still match the Administrator preset.
-- =====================================================================
UPDATE app_users SET permissions = permissions || ',EXPORT_EXCEL'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' AND (',' || permissions || ',') NOT LIKE '%,EXPORT_EXCEL,%';

UPDATE roles SET permissions = permissions || ',EXPORT_EXCEL'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' AND (',' || permissions || ',') NOT LIKE '%,EXPORT_EXCEL,%';
