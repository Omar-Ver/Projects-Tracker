-- =====================================================================
-- V20: the Dashboard becomes a section an administrator can switch off per user or role (SEE_DASHBOARD).
-- Until now everyone could open it, so everyone keeps it; untick it in Users & Roles to take it away.
-- =====================================================================
UPDATE app_users SET permissions = CASE WHEN permissions IS NULL OR permissions = '' THEN 'SEE_DASHBOARD'
                                        ELSE permissions || ',SEE_DASHBOARD' END
 WHERE permissions IS NULL OR permissions NOT LIKE '%SEE_DASHBOARD%';

UPDATE roles SET permissions = CASE WHEN permissions IS NULL OR permissions = '' THEN 'SEE_DASHBOARD'
                                    ELSE permissions || ',SEE_DASHBOARD' END
 WHERE permissions IS NULL OR permissions NOT LIKE '%SEE_DASHBOARD%';
