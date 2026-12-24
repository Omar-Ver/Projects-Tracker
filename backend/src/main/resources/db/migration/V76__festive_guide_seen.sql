-- The festive designs whose short guide (which icon turns it on and off) a user has already seen, e.g. "christmas,ramadan". Shown once.
ALTER TABLE app_users ADD COLUMN festive_seen VARCHAR(200);
