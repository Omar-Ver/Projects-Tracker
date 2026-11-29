-- Position budget per PO line (what we pay for each position on the line after our margin). Empty = still to be set.
ALTER TABLE po_line_items ADD COLUMN position_budget NUMERIC(14,2);
