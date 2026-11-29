-- Headcount can be fractional (e.g. PO Qty 21 units over 9 months = 2.333333 people).
ALTER TABLE po_line_items DROP CONSTRAINT ck_line_headcount;
ALTER TABLE po_line_items ALTER COLUMN headcount SET DATA TYPE NUMERIC(12,6);
ALTER TABLE po_line_items ADD CONSTRAINT ck_line_headcount CHECK (headcount > 0);
