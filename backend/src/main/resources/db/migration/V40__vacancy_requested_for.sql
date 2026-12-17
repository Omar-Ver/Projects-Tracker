-- V40: a replacement position can be requested for a specific candidate from their profile ("Reserve the position"):
-- the vacancy on the leaver's exact PO line remembers who it is meant for until it is filled.
ALTER TABLE vacant_positions ADD COLUMN requested_for_employee_id BIGINT;
ALTER TABLE vacant_positions ADD CONSTRAINT fk_vacancy_requested_for
    FOREIGN KEY (requested_for_employee_id) REFERENCES employees (id) ON DELETE SET NULL;
