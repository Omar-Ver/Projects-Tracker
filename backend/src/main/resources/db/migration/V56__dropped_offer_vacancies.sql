-- A candidate who dropped the offer never worked here, so the position that opened again isn't a replacement for them.
-- It goes back to what it was: replacing whoever the position they took was replacing, or a plain vacancy.
UPDATE vacant_positions v
   SET vacated_by_employee_id = (SELECT f.vacated_by_employee_id FROM vacant_positions f
                                  WHERE f.filled_by_employee_id = v.vacated_by_employee_id AND f.id <> v.id
                                  ORDER BY f.id DESC LIMIT 1)
 WHERE v.vacated_by_employee_id IN (SELECT id FROM employees WHERE exit_type = 'DROPPED' AND status = 'RESIGNED');

UPDATE employees SET replacement_requested = NULL WHERE exit_type = 'DROPPED' AND status = 'RESIGNED';
