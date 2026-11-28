-- =====================================================================
-- V3: per-user permissions (role presets + live toggles) and per-record change history.
-- =====================================================================

-- Comma-separated permissions: PROJECTS, POS, EMPLOYEES, INVOICES, DELETE, AUDIT, ADMIN
ALTER TABLE app_users ADD COLUMN permissions VARCHAR(500);

UPDATE app_users SET permissions = 'PROJECTS,POS,EMPLOYEES,INVOICES,DELETE,AUDIT,ADMIN' WHERE role = 'ADMIN';
-- Former "Manager" accounts become Delivery & PMO Leads with the same day-to-day rights.
UPDATE app_users SET role = 'PMO', permissions = 'PROJECTS,POS,EMPLOYEES,INVOICES' WHERE role = 'MANAGER';
-- ...plus Delete if the old "managers may delete" setting was on.
UPDATE app_users SET permissions = permissions || ',DELETE'
 WHERE role = 'PMO'
   AND EXISTS (SELECT 1 FROM system_settings WHERE setting_key = 'access.managers_can_delete' AND setting_value = 'true');
UPDATE app_users SET permissions = '' WHERE permissions IS NULL;
ALTER TABLE app_users ALTER COLUMN permissions SET NOT NULL;
DELETE FROM system_settings WHERE setting_key = 'access.managers_can_delete';

-- Link activity-log rows to the record they belong to (timeline on each project, PO, employee).
ALTER TABLE audit_log ADD COLUMN entity_id BIGINT;
CREATE INDEX ix_audit_entity ON audit_log (entity_type, entity_id);
