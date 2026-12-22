-- Confirmed: this person is still invoiced on their PO after its end date, through this day (what is left on the line covers it).
ALTER TABLE po_assignments ADD COLUMN past_end_until DATE;
