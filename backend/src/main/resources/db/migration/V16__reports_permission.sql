-- =====================================================================
-- V16: the Reports section (SEE_REPORTS). Everyone who can open Employees gets it, so nobody loses
-- anything and reports never show more than the user already sees elsewhere.
-- =====================================================================
UPDATE app_users SET permissions = permissions || ',SEE_REPORTS'
 WHERE permissions LIKE '%SEE_EMPLOYEES%' AND permissions NOT LIKE '%SEE_REPORTS%';

UPDATE roles SET permissions = permissions || ',SEE_REPORTS'
 WHERE (permissions LIKE '%SEE_EMPLOYEES%' OR preset IS NOT NULL) AND permissions NOT LIKE '%SEE_REPORTS%';
