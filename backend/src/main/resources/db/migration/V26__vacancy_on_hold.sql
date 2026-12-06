-- =====================================================================
-- V26: a vacant position can be put ON_HOLD (status) and resumed later. It keeps its place on the PO line but
-- can't be filled while held. Days held are counted: earlier holds add up in held_days, the current one runs
-- from hold_since.
-- =====================================================================
ALTER TABLE vacant_positions ADD COLUMN hold_since DATE;            -- start of the current hold (null when not held)
ALTER TABLE vacant_positions ADD COLUMN held_days INT DEFAULT 0 NOT NULL;   -- days of holds that have ended
ALTER TABLE vacant_positions ADD COLUMN hold_reason VARCHAR(500);   -- why it is (or last was) on hold
ALTER TABLE vacant_positions ADD COLUMN held_by VARCHAR(100);
