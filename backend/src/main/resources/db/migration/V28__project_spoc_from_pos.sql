-- Projects take the SPOC of their POs: the one on the latest PO that names a SPOC.
-- Projects that already have their own SPOC keep it.
UPDATE projects
SET spoc_email = (SELECT o.spoc_email FROM purchase_orders o
                  WHERE o.project_id = projects.id AND o.spoc_name IS NOT NULL AND TRIM(o.spoc_name) <> ''
                  ORDER BY o.start_date DESC, o.id DESC LIMIT 1),
    spoc_name  = (SELECT o.spoc_name FROM purchase_orders o
                  WHERE o.project_id = projects.id AND o.spoc_name IS NOT NULL AND TRIM(o.spoc_name) <> ''
                  ORDER BY o.start_date DESC, o.id DESC LIMIT 1)
WHERE (spoc_name IS NULL OR TRIM(spoc_name) = '')
  AND EXISTS (SELECT 1 FROM purchase_orders o
              WHERE o.project_id = projects.id AND o.spoc_name IS NOT NULL AND TRIM(o.spoc_name) <> '');
