-- A vacant position can be opened on a project before its PO arrives: no PO line (and maybe no rate) yet.
-- Such positions show as "PO missing" until a PO line is assigned. project_id is then the position's project.
ALTER TABLE vacant_positions ALTER COLUMN line_item_id DROP NOT NULL;
ALTER TABLE vacant_positions ALTER COLUMN monthly_rate DROP NOT NULL;
