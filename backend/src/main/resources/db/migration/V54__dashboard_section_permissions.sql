-- =====================================================================
-- V54: the Dashboard's parts become permissions of their own (SECTION kind):
--   SEE_DASH_SUMMARY  (revenue and the figure cards at the top)
--   SEE_DASH_PROJECTS (By project)
--   SEE_DASH_POS      (Purchase orders & line items)
-- Everyone who can open the Dashboard now gets all three, so nobody loses anything; administrators take them
-- away per user or role. Users and roles left on a preset (no list stored) get them from the preset.
-- =====================================================================
UPDATE app_users
   SET permissions = permissions || ',SEE_DASH_SUMMARY,SEE_DASH_PROJECTS,SEE_DASH_POS'
 WHERE permissions IS NOT NULL AND (',' || permissions || ',') LIKE '%,SEE_DASHBOARD,%';
UPDATE roles
   SET permissions = permissions || ',SEE_DASH_SUMMARY,SEE_DASH_PROJECTS,SEE_DASH_POS'
 WHERE permissions IS NOT NULL AND (',' || permissions || ',') LIKE '%,SEE_DASHBOARD,%';
