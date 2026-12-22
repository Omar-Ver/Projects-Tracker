-- People with no allocation and no position have nothing saying which client they were for. While only one client has ever had
-- projects, it can only be that one; otherwise they are left as they are (seen by everyone who may see employees).
UPDATE employees SET placement_client_id = (SELECT MIN(p.client_id) FROM projects p)
WHERE placement_client_id IS NULL
  AND (SELECT COUNT(DISTINCT p.client_id) FROM projects p WHERE p.client_id IS NOT NULL) = 1
  AND NOT EXISTS (SELECT 1 FROM po_assignments a WHERE a.employee_id = employees.id)
  AND NOT EXISTS (SELECT 1 FROM vacant_positions v WHERE v.filled_by_employee_id = employees.id OR v.vacated_by_employee_id = employees.id);
