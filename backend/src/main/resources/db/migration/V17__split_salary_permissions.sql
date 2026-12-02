-- =====================================================================
-- V17: "Salaries & budgets" (SEE_SALARIES) becomes four separate field permissions:
--   SEE_SALARY, SEE_POSITION_BUDGET, SEE_MARGINS, SEE_SALARY_INCREASES.
-- Everyone who had it gets all four, so nothing changes until an administrator unticks one.
-- =====================================================================
UPDATE app_users SET permissions = REPLACE(permissions, 'SEE_SALARIES', 'SEE_MARGINS,SEE_POSITION_BUDGET,SEE_SALARY,SEE_SALARY_INCREASES')
 WHERE permissions LIKE '%SEE_SALARIES%';

UPDATE roles SET permissions = REPLACE(permissions, 'SEE_SALARIES', 'SEE_MARGINS,SEE_POSITION_BUDGET,SEE_SALARY,SEE_SALARY_INCREASES')
 WHERE permissions LIKE '%SEE_SALARIES%';
