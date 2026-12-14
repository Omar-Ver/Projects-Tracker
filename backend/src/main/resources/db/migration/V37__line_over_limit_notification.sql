-- V37: "PO line over its limit" is a notification of its own (a line has billed more than its budget).
-- Whoever is told about PO lines running out is told about this too; administrators can untick it per user or role.
UPDATE app_users SET permissions = permissions || ',NOTIFY_LINE_OVER_LIMIT'
 WHERE (',' || permissions || ',') LIKE '%,NOTIFY_PO_LINES,%' OR (',' || permissions || ',') LIKE '%,ADMIN,%';
UPDATE roles SET permissions = permissions || ',NOTIFY_LINE_OVER_LIMIT'
 WHERE (',' || permissions || ',') LIKE '%,NOTIFY_PO_LINES,%' OR (',' || permissions || ',') LIKE '%,ADMIN,%';
