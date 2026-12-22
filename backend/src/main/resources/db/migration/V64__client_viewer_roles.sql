-- Roles chosen to see a restricted client, beside the users in client_viewers: whoever has the role at the time sees it.
CREATE TABLE client_viewer_roles (
    client_id BIGINT NOT NULL,
    role_id   BIGINT NOT NULL,
    CONSTRAINT pk_client_viewer_roles PRIMARY KEY (client_id, role_id),
    CONSTRAINT fk_client_viewer_roles_client FOREIGN KEY (client_id) REFERENCES clients (id) ON DELETE CASCADE,
    CONSTRAINT fk_client_viewer_roles_role FOREIGN KEY (role_id) REFERENCES roles (id) ON DELETE CASCADE
);
CREATE INDEX ix_client_viewer_roles_role ON client_viewer_roles (role_id);
