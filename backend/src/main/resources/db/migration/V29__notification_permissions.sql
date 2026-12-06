-- V29: which notifications (bell) a user or role gets is now a permission per kind of notification.
-- A notification also needs a section it is about, so everyone keeps what they got before:
--   NOTIFY_PO_ENDING  people on closed / ending POs   (Purchase Orders or Employees section)
--   NOTIFY_PO_LINES   PO lines running out             (Purchase Orders section)
--   NOTIFY_TEMP_IDS   temporary Employee IDs          (Employees section)
--   NOTIFY_NO_PO      positions waiting for a PO       (Purchase Orders or Projects section)
-- Administrators get all of them.
UPDATE app_users SET permissions = permissions || ',NOTIFY_PO_ENDING'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' OR (',' || permissions || ',') LIKE '%,SEE_POS,%' OR (',' || permissions || ',') LIKE '%,SEE_EMPLOYEES,%';
UPDATE app_users SET permissions = permissions || ',NOTIFY_PO_LINES'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' OR (',' || permissions || ',') LIKE '%,SEE_POS,%';
UPDATE app_users SET permissions = permissions || ',NOTIFY_TEMP_IDS'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' OR (',' || permissions || ',') LIKE '%,SEE_EMPLOYEES,%';
UPDATE app_users SET permissions = permissions || ',NOTIFY_NO_PO'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' OR (',' || permissions || ',') LIKE '%,SEE_POS,%' OR (',' || permissions || ',') LIKE '%,SEE_PROJECTS,%';

UPDATE roles SET permissions = permissions || ',NOTIFY_PO_ENDING'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' OR (',' || permissions || ',') LIKE '%,SEE_POS,%' OR (',' || permissions || ',') LIKE '%,SEE_EMPLOYEES,%';
UPDATE roles SET permissions = permissions || ',NOTIFY_PO_LINES'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' OR (',' || permissions || ',') LIKE '%,SEE_POS,%';
UPDATE roles SET permissions = permissions || ',NOTIFY_TEMP_IDS'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' OR (',' || permissions || ',') LIKE '%,SEE_EMPLOYEES,%';
UPDATE roles SET permissions = permissions || ',NOTIFY_NO_PO'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%' OR (',' || permissions || ',') LIKE '%,SEE_POS,%' OR (',' || permissions || ',') LIKE '%,SEE_PROJECTS,%';

