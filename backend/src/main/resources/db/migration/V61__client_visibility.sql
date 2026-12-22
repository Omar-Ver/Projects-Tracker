-- Who may see a client. restricted = false: everyone (as before). restricted = true: only the users listed here, and administrators;
-- with nobody listed, administrators only. Everything under the client (projects, POs, people, invoices...) follows it.
ALTER TABLE clients ADD COLUMN restricted BOOLEAN DEFAULT FALSE NOT NULL;
CREATE TABLE client_viewers (
    client_id BIGINT NOT NULL,
    user_id   BIGINT NOT NULL,
    CONSTRAINT pk_client_viewers PRIMARY KEY (client_id, user_id),
    CONSTRAINT fk_client_viewers_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE,
    CONSTRAINT fk_client_viewers_user FOREIGN KEY (user_id) REFERENCES app_users (id) ON DELETE CASCADE
);
CREATE INDEX ix_client_viewers_user ON client_viewers (user_id);
-- The client of someone whose only allocation is deleted when they drop the offer, so they stay under that client.
ALTER TABLE employees ADD COLUMN placement_client_id BIGINT;
ALTER TABLE employees ADD CONSTRAINT fk_employees_placement_client FOREIGN KEY (placement_client_id) REFERENCES clients (id) ON DELETE SET NULL;
