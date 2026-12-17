-- Personal documents (ID, passport, ...) among a person's files: only people with the "Personal documents" permission see them.
ALTER TABLE employee_attachments ADD COLUMN personal BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE employee_attachments ADD COLUMN doc_type VARCHAR(40);
-- A candidate who dropped the offer before joining is kept like a resigned person, with exit type DROPPED.
