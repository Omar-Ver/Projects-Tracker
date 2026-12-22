-- A user's own title (e.g. "Senior Recruiter"), separate from their role.
ALTER TABLE app_users ADD COLUMN title VARCHAR(100);
-- Permissions given to one person on top of their role's (comma-separated names); "permissions" holds the role's and these together.
ALTER TABLE app_users ADD COLUMN extra_permissions VARCHAR(4000) DEFAULT '' NOT NULL;
