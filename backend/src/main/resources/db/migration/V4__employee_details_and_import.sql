-- Extra employee / vacancy details that come from the HR tracking sheet (Excel import).

-- Email and phone become optional: older records and some imported rows have neither.
-- The UNIQUE indexes stay; NULLs never collide.
ALTER TABLE employees ALTER COLUMN email DROP NOT NULL;
ALTER TABLE employees ALTER COLUMN email_normalized DROP NOT NULL;
ALTER TABLE employees ALTER COLUMN phone DROP NOT NULL;
ALTER TABLE employees ALTER COLUMN phone_normalized DROP NOT NULL;

ALTER TABLE employees ADD COLUMN short_name VARCHAR(100);
ALTER TABLE employees ADD COLUMN team VARCHAR(100);
ALTER TABLE employees ADD COLUMN recruiter VARCHAR(100);
ALTER TABLE employees ADD COLUMN notice_period VARCHAR(30);
-- What we pay for the position after our margin is taken from the PO unit price.
ALTER TABLE employees ADD COLUMN position_budget NUMERIC(14,2);
ALTER TABLE employees ADD COLUMN resignation_reason VARCHAR(500);
ALTER TABLE employees ADD COLUMN resigned_on DATE;
ALTER TABLE employees ADD COLUMN notes VARCHAR(2000);

ALTER TABLE vacant_positions ADD COLUMN position_budget NUMERIC(14,2);
ALTER TABLE vacant_positions ADD COLUMN notes VARCHAR(500);
