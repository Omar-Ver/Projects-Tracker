-- Phone numbers are kept as "+country number". Egyptian mobiles were mostly saved without +20: add it, digits unchanged.
-- Anything else (two numbers in one box, a digit too many) stays as it is, for someone to correct.
UPDATE employees SET phone = '+20 ' || SUBSTRING(phone_normalized, 2), phone_normalized = '+20' || SUBSTRING(phone_normalized, 2)
WHERE LENGTH(phone_normalized) = 11 AND phone NOT LIKE '%/%' AND SUBSTRING(phone_normalized, 1, 3) IN ('010', '011', '012', '015')
  AND NOT EXISTS (SELECT 1 FROM employees o WHERE o.id <> employees.id AND o.phone_normalized = '+20' || SUBSTRING(employees.phone_normalized, 2));
UPDATE employees SET phone = '+20 ' || SUBSTRING(phone_normalized, 5), phone_normalized = '+20' || SUBSTRING(phone_normalized, 5)
WHERE LENGTH(phone_normalized) = 14 AND SUBSTRING(phone_normalized, 1, 6) IN ('+20010', '+20011', '+20012', '+20015')
  AND NOT EXISTS (SELECT 1 FROM employees o WHERE o.id <> employees.id AND o.phone_normalized = '+20' || SUBSTRING(employees.phone_normalized, 5));
UPDATE employees SET phone = '+20 ' || SUBSTRING(phone_normalized, 4)
WHERE LENGTH(phone_normalized) = 13 AND SUBSTRING(phone_normalized, 1, 5) IN ('+2010', '+2011', '+2012', '+2015');
UPDATE talent_candidates SET phone = '+20 ' || SUBSTRING(phone_normalized, 2), phone_normalized = '+20' || SUBSTRING(phone_normalized, 2)
WHERE LENGTH(phone_normalized) = 11 AND phone NOT LIKE '%/%' AND SUBSTRING(phone_normalized, 1, 3) IN ('010', '011', '012', '015');
UPDATE talent_candidates SET phone = '+20 ' || SUBSTRING(phone_normalized, 5), phone_normalized = '+20' || SUBSTRING(phone_normalized, 5)
WHERE LENGTH(phone_normalized) = 14 AND SUBSTRING(phone_normalized, 1, 6) IN ('+20010', '+20011', '+20012', '+20015');
UPDATE talent_candidates SET phone = '+20 ' || SUBSTRING(phone_normalized, 4)
WHERE LENGTH(phone_normalized) = 13 AND SUBSTRING(phone_normalized, 1, 5) IN ('+2010', '+2011', '+2012', '+2015');
UPDATE spoc_profiles SET phone = '+20 ' || SUBSTRING(phone, 2)
WHERE LENGTH(phone) = 11 AND phone NOT LIKE '% %' AND phone NOT LIKE '%-%' AND SUBSTRING(phone, 1, 3) IN ('010', '011', '012', '015');
