-- Single point of contact (client side) responsible for a PO, e.g. "Mostafa Abotalb" for the CBU POs.
ALTER TABLE purchase_orders ADD COLUMN spoc_name VARCHAR(150);
ALTER TABLE purchase_orders ADD COLUMN spoc_email VARCHAR(200);
CREATE INDEX ix_po_spoc ON purchase_orders (spoc_name);
