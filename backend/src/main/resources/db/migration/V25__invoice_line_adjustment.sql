-- V25: issued invoice rows keep whether they come from a cost split, and which kind:
-- ONE_OFF (one month) or ONGOING (a period). The billing sheet colours them.
ALTER TABLE invoice_lines ADD COLUMN adjustment VARCHAR(20);
