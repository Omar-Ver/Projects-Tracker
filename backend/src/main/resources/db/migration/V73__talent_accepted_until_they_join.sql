-- An accepted candidate and their position stay in the Talent Pool until they join.
-- join_date: when they are expected, until they are onboarded (from then on it is the employee's own hiring date).
-- more_open: candidates may still be added although someone is accepted (an exception, with its reason).
-- hired_at: when the hiring form was saved; empty for those hired before this existed, who have nothing left to show.
ALTER TABLE talent_applications ADD COLUMN join_date DATE;
ALTER TABLE talent_applications ADD COLUMN more_open BOOLEAN DEFAULT FALSE NOT NULL;
ALTER TABLE talent_applications ADD COLUMN more_reason VARCHAR(200);
ALTER TABLE talent_applications ADD COLUMN hired_at TIMESTAMP;

-- Whose farewell (the globe vanishing on the joining day) each user has seen: shown once to each.
CREATE TABLE talent_farewells_seen (
    user_id         BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    application_id  BIGINT NOT NULL REFERENCES talent_applications(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, application_id)
);
CREATE INDEX ix_talent_farewells_application ON talent_farewells_seen(application_id);
