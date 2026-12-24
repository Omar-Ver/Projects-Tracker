-- The festive looks a user switched off for themselves, for this season only, e.g. "system:christmas-2026,profile:christmas-2026".
ALTER TABLE app_users ADD COLUMN festive_off VARCHAR(200);
