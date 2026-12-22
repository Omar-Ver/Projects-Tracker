-- The level a position asks for. Empty: taken from its title, else from the person who left it.
ALTER TABLE vacant_positions ADD COLUMN seniority VARCHAR(50);
-- A candidate's own level. Empty: the same as the position they are on.
ALTER TABLE talent_candidates ADD COLUMN seniority VARCHAR(50);
