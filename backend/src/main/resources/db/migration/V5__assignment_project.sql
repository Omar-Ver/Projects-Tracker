-- One PO can serve several projects (e.g. hiring batches "Cash", "Cash 25", "Cash 25-2" on the same PO).
-- The project a person (or vacancy) belongs to; NULL = the PO's own project.
ALTER TABLE po_assignments ADD COLUMN project_id BIGINT;
ALTER TABLE po_assignments ADD CONSTRAINT fk_asg_project FOREIGN KEY (project_id) REFERENCES projects (id);
ALTER TABLE vacant_positions ADD COLUMN project_id BIGINT;
ALTER TABLE vacant_positions ADD CONSTRAINT fk_vac_project FOREIGN KEY (project_id) REFERENCES projects (id);
