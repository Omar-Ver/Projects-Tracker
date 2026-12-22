-- What a candidate expects to be paid a month: their current salary once hired.
ALTER TABLE talent_candidates ADD COLUMN expected_salary NUMERIC(14,2);
-- Where the client stands on this candidate for this position (sent, interview, accepted...), in the words chosen.
ALTER TABLE talent_applications ADD COLUMN client_status VARCHAR(60);
