-- Add candidate with "auto-generate" ticked sent the generated ID (EMP-XXXX) in the request, so the person was saved as
-- having a real HR code instead of a temporary ID. Flag those system-made codes as temporary again (as V13 did).
UPDATE employees SET system_employee_id = TRUE
 WHERE system_employee_id = FALSE
   AND status <> 'RESIGNED'
   AND (employee_id LIKE 'EMP-%' OR employee_id LIKE 'NEW-%');
