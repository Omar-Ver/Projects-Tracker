-- V31: "Candidate changes" and "Project changes" notifications (changes other people make, for information only).
-- Administrators get them; give them to other roles or users in Users & Roles.
UPDATE app_users SET permissions = permissions || ',NOTIFY_EMPLOYEE_CHANGES,NOTIFY_PROJECT_CHANGES'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%';
UPDATE roles SET permissions = permissions || ',NOTIFY_EMPLOYEE_CHANGES,NOTIFY_PROJECT_CHANGES'
 WHERE (',' || permissions || ',') LIKE '%,ADMIN,%';
