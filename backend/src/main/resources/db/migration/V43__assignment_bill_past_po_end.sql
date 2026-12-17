-- PO work entered on purpose for a period after its PO ended (Add past PO / fixing a PO history entry): billed for
-- those dates too, as long as the PO line has budget left. Other entries stop billing at the PO end as before.
ALTER TABLE po_assignments ADD COLUMN bill_past_po_end BOOLEAN NOT NULL DEFAULT FALSE;
