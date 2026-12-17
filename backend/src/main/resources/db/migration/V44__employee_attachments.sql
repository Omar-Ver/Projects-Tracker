-- Files kept on a person's profile: e-mails (.eml / .msg), PDFs and pictures. Stored in the database so backups include them.
CREATE TABLE employee_attachments (
    id           BIGSERIAL    PRIMARY KEY,
    employee_id  BIGINT       NOT NULL REFERENCES employees(id) ON DELETE CASCADE,
    kind         VARCHAR(10)  NOT NULL,
    file_name    VARCHAR(255) NOT NULL,
    content_type VARCHAR(100) NOT NULL,
    size_bytes   BIGINT       NOT NULL,
    note         VARCHAR(500),
    uploaded_by  VARCHAR(100),
    uploaded_at  TIMESTAMP    NOT NULL,
    data         BYTEA        NOT NULL
);
CREATE INDEX ix_employee_attachments_employee ON employee_attachments(employee_id);
