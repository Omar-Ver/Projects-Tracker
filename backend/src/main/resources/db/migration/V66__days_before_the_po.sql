-- Someone worked before their PO started: since when, and the temporary unit price of those days. Kept when the position
-- goes on a PO line (whose price replaces monthly_rate), so the days no PO covers stay visible.
ALTER TABLE vacant_positions ADD COLUMN waited_from DATE;
ALTER TABLE vacant_positions ADD COLUMN temporary_rate NUMERIC(14, 2);
