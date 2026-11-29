-- Contract end date per employee, used by the Upcoming renewals tab.
-- Empty = not tracked yet; the renewal list then uses the end date of the PO they are on.
ALTER TABLE employees ADD COLUMN contract_end_date DATE;
