-- =====================================================================
-- V22: a cancelled vacancy keeps why, when and by whom it was cancelled.
-- =====================================================================
ALTER TABLE vacant_positions ADD COLUMN cancel_reason VARCHAR(500);
ALTER TABLE vacant_positions ADD COLUMN cancelled_at TIMESTAMP;
ALTER TABLE vacant_positions ADD COLUMN cancelled_by VARCHAR(100);
