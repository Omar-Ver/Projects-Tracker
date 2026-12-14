-- V38: how someone left. CONTRACT_END = contract not renewed / ended (shown as "Contract ending" / "Contract ended",
-- still counted with the resigned); empty = resigned. People already ended through Renewals get CONTRACT_END.
ALTER TABLE employees ADD COLUMN exit_type VARCHAR(20);
UPDATE employees SET exit_type = 'CONTRACT_END'
 WHERE status IN ('RESIGNING', 'RESIGNED')
   AND LOWER(TRIM(resignation_reason)) IN ('contract not renewed', 'contract ended', 'contract end', 'end of contract');
