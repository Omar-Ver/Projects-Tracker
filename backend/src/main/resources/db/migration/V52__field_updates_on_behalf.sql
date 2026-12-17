-- A field changed by someone acting for another user under a delegation: whose behalf it was on.
ALTER TABLE employee_field_updates ADD COLUMN on_behalf_of VARCHAR(100);
