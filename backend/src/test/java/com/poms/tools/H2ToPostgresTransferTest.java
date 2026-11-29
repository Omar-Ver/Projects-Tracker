package com.poms.tools;

import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;

import static org.assertj.core.api.Assertions.assertThat;

/** Runs the transfer between two H2 files (PostgreSQL mode): same code path, minus PostgreSQL's sequence call. */
class H2ToPostgresTransferTest {

    private static final String OPTS = ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH";

    @Test
    void copiesAllRowsKeepsIdsAndMovesIdCounters(@TempDir Path dir) throws Exception {
        String src = dir.resolve("src/poms").toString().replace('\\', '/');
        String dst = "jdbc:h2:file:" + dir.resolve("dst/poms").toString().replace('\\', '/') + OPTS;
        Flyway.configure().dataSource("jdbc:h2:file:" + src + OPTS, "sa", "").locations("classpath:db/migration").load().migrate();
        try (Connection c = DriverManager.getConnection("jdbc:h2:file:" + src + OPTS, "sa", ""); Statement s = c.createStatement()) {
            s.execute("INSERT INTO projects (id, name, created_at) VALUES (5, 'E-Shop', CURRENT_TIMESTAMP)");
            s.execute("INSERT INTO purchase_orders (id, po_number, project_id, start_date, end_date, currency, status, created_at) "
                    + "VALUES (7, 'PO-1', 5, DATE '2026-01-01', DATE '2026-12-31', 'EGP', 'ACTIVE', CURRENT_TIMESTAMP)");
            s.execute("INSERT INTO po_line_items (id, purchase_order_id, line_number, description, monthly_rate, headcount, allocated_amount, position_budget) "
                    + "VALUES (9, 7, '1', 'Dev', 1000, 2.333333, 28000, 700)");
        }

        int code = H2ToPostgresTransfer.run(new String[]{"--from=" + src, "--to=" + dst, "--user=sa"});
        assertThat(code).isZero();

        try (Connection c = DriverManager.getConnection(dst, "sa", ""); Statement s = c.createStatement()) {
            ResultSet r = s.executeQuery("SELECT headcount, position_budget, purchase_order_id FROM po_line_items WHERE id = 9");
            assertThat(r.next()).isTrue();
            assertThat(r.getBigDecimal(1)).isEqualByComparingTo("2.333333");
            assertThat(r.getBigDecimal(2)).isEqualByComparingTo("700");
            assertThat(r.getLong(3)).isEqualTo(7);
            // a new project gets an id after the copied ones
            s.execute("INSERT INTO projects (name, created_at) VALUES ('Next', CURRENT_TIMESTAMP)");
            ResultSet n = s.executeQuery("SELECT id FROM projects WHERE name = 'Next'");
            n.next();
            assertThat(n.getLong(1)).isGreaterThan(5);
        }

        // a second run into a target that has data is refused unless --replace
        assertThat(H2ToPostgresTransfer.run(new String[]{"--from=" + src, "--to=" + dst, "--user=sa"})).isEqualTo(4);
        assertThat(H2ToPostgresTransfer.run(new String[]{"--from=" + src, "--to=" + dst, "--user=sa", "--replace"})).isZero();
    }
}
