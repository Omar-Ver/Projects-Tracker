-- =====================================================================
-- V53: parts of a candidate's profile and unit prices become permissions of their own (FIELD kind):
--   SEE_UNIT_PRICE, SEE_ACTIVE_PO, SEE_PO_HISTORY, SEE_CHANGE_HISTORY, SEE_PROFILE_UPDATES
-- Everyone (users and roles) gets them now, so nobody loses anything they could see; administrators take them
-- away where needed. SEE_UPDATE_TAGS ("updated by" next to a field) is new and given to nobody: it is ticked for
-- the specific people who should see it.
-- Saved reports can be shared with everyone who can open Reports.
-- =====================================================================
UPDATE app_users
   SET permissions = TRIM(BOTH ',' FROM COALESCE(permissions, '') || ',SEE_UNIT_PRICE,SEE_ACTIVE_PO,SEE_PO_HISTORY,SEE_CHANGE_HISTORY,SEE_PROFILE_UPDATES');
UPDATE roles
   SET permissions = TRIM(BOTH ',' FROM COALESCE(permissions, '') || ',SEE_UNIT_PRICE,SEE_ACTIVE_PO,SEE_PO_HISTORY,SEE_CHANGE_HISTORY,SEE_PROFILE_UPDATES');

ALTER TABLE saved_filters ADD COLUMN shared BOOLEAN DEFAULT FALSE NOT NULL;
