package com.poms.tools;

import org.flywaydb.core.Flyway;

import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.*;
import java.util.*;

/**
 * One-off copy of every row from the built-in H2 database file into PostgreSQL (or another database the app
 * supports). Run with the app stopped:
 *
 * <pre>
 *   $env:DB_URL="jdbc:postgresql://localhost:5432/poms"; $env:DB_USER="poms"; $env:DB_PASSWORD="..."
 *   java -jar po-management-system-1.0.0.jar transfer-from-h2 --from=data\poms
 * </pre>
 *
 * Steps: create/upgrade the target tables (same Flyway scripts as the app), check the two databases are on the same
 * schema version, refuse to write into a target that already has data (unless --replace), copy each table in
 * foreign-key order keeping the ids, move the id counters past the copied ids, then compare row counts.
 * The H2 file is opened read-only and never changed.
 */
public final class H2ToPostgresTransfer {

    public static final String COMMAND = "transfer-from-h2";

    /** Tables the Flyway scripts fill with reference rows (V15: the built-in roles). */
    private static final List<String> SEEDED_BY_MIGRATIONS = List.of("roles");

    private H2ToPostgresTransfer() {}

    public static int run(String[] args) {
        Map<String, String> opt = new HashMap<>();
        for (String a : args) {
            if (a.startsWith("--")) {
                int eq = a.indexOf('=');
                if (eq > 0) opt.put(a.substring(2, eq), a.substring(eq + 1)); else opt.put(a.substring(2), "true");
            }
        }
        if (opt.containsKey("help")) { usage(); return 0; }
        String from = opt.getOrDefault("from", "data/poms").replace('\\', '/');
        if (from.endsWith(".mv.db")) from = from.substring(0, from.length() - ".mv.db".length());
        String toUrl = opt.getOrDefault("to", System.getenv("DB_URL"));
        String user = opt.getOrDefault("user", Optional.ofNullable(System.getenv("DB_USER")).orElse("poms"));
        String password = Optional.ofNullable(System.getenv("DB_PASSWORD")).orElse(opt.getOrDefault("password", ""));
        boolean replace = opt.containsKey("replace");

        if (toUrl == null || toUrl.isBlank()) {
            System.err.println("Set DB_URL (e.g. jdbc:postgresql://localhost:5432/poms), DB_USER and DB_PASSWORD, or pass --to=...");
            usage();
            return 2;
        }
        if (!Files.exists(Path.of(from + ".mv.db"))) {
            System.err.println("H2 database file not found: " + Path.of(from + ".mv.db").toAbsolutePath()
                    + "\nPass --from=<folder>/poms (the path of poms.mv.db without the .mv.db ending).");
            return 2;
        }
        String sourceUrl = "jdbc:h2:file:" + from + ";MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;IFEXISTS=TRUE;ACCESS_MODE_DATA=r";
        System.out.println("Source (read-only): " + Path.of(from + ".mv.db").toAbsolutePath());
        System.out.println("Target:             " + toUrl + " (user " + user + ")");

        try {
            System.out.println("1/5 Creating or upgrading the target tables...");
            Flyway.configure().dataSource(toUrl, user, password).locations("classpath:db/migration").load().migrate();

            try (Connection src = open(sourceUrl, "sa", "", true);
                 Connection dst = open(toUrl, user, password, false)) {
                String srcVersion = schemaVersion(src), dstVersion = schemaVersion(dst);
                System.out.println("2/5 Schema version: source " + srcVersion + ", target " + dstVersion);
                if (!Objects.equals(srcVersion, dstVersion)) {
                    System.err.println("The two databases are on different versions. Start the current app once on the H2 file"
                            + " (it upgrades it), stop it, and run this again.");
                    return 3;
                }
                List<String> tables = tables(src);
                List<String> ordered = fkOrder(dst, tables);
                boolean postgres = dst.getMetaData().getDatabaseProductName().toLowerCase(Locale.ROOT).contains("postgres");

                // Rows the migrations themselves insert (the built-in roles) aren't "existing data": the source has
                // its own copy of them, so they are cleared and copied like everything else.
                long existing = 0;
                for (String t : ordered) if (!SEEDED_BY_MIGRATIONS.contains(t)) existing += count(dst, t);
                if (existing == 0)
                    for (String t : SEEDED_BY_MIGRATIONS)
                        if (ordered.contains(t)) try (Statement st = dst.createStatement()) { st.executeUpdate("DELETE FROM " + t); }
                if (existing > 0) {
                    if (!replace) {
                        System.err.println("The target already has " + existing + " row(s). Nothing was copied."
                                + "\nRun again with --replace to empty the target first (everything in it is deleted).");
                        return 4;
                    }
                    System.out.println("3/5 Emptying the target (--replace)...");
                    emptyAll(dst, ordered, postgres);
                } else System.out.println("3/5 Target is empty.");

                System.out.println("4/5 Copying...");
                dst.setAutoCommit(false);
                Map<String, long[]> counts = new LinkedHashMap<>();
                for (String t : ordered) {
                    long n = copy(src, dst, t);
                    counts.put(t, new long[]{n, 0});
                    System.out.printf("    %-24s %,8d rows%n", t, n);
                }
                resetIds(dst, ordered, postgres);
                dst.commit();
                dst.setAutoCommit(true);

                System.out.println("5/5 Checking row counts...");
                boolean ok = true;
                for (String t : ordered) {
                    long s = count(src, t), d = count(dst, t);
                    if (s != d) { ok = false; System.err.println("    MISMATCH " + t + ": source " + s + ", target " + d); }
                }
                if (!ok) return 5;
                long total = counts.values().stream().mapToLong(c -> c[0]).sum();
                System.out.printf("Done: %,d rows in %d tables copied. Start the app with SPRING_PROFILES_ACTIVE=postgres.%n", total, ordered.size());
                return 0;
            }
        } catch (SQLException e) {
            String msg = String.valueOf(e.getMessage());
            if (msg.contains("Database may be already in use") || msg.contains("locked"))
                System.err.println("The H2 file is in use. Stop the app first, then run this again.");
            else System.err.println("Failed: " + msg);
            return 1;
        } catch (Exception e) {
            System.err.println("Failed: " + e.getMessage());
            return 1;
        }
    }

    private static void usage() {
        System.out.println("""
                Copy all data from the built-in H2 database into PostgreSQL.
                  Stop the app first. Then, in PowerShell:
                    $env:DB_URL="jdbc:postgresql://localhost:5432/poms"; $env:DB_USER="poms"; $env:DB_PASSWORD="<password>"
                    java -jar po-management-system-1.0.0.jar transfer-from-h2 --from=data\\poms
                  Options:
                    --from=PATH   the H2 file without .mv.db (default data/poms)
                    --to=URL      target JDBC URL (default: DB_URL)
                    --replace     empty the target first if it already has data
                """);
    }

    private static Connection open(String url, String user, String password, boolean readOnly) throws SQLException {
        Connection c = DriverManager.getConnection(url, user, password);
        if (readOnly) c.setReadOnly(true);
        return c;
    }

    private static String schemaVersion(Connection c) throws SQLException {
        try (Statement s = c.createStatement();
             ResultSet r = s.executeQuery("SELECT version FROM flyway_schema_history WHERE success = TRUE AND version IS NOT NULL ORDER BY installed_rank DESC")) {
            return r.next() ? r.getString(1) : null;
        }
    }

    /** Application tables in the H2 file (everything in its main schema except Flyway's history). */
    private static List<String> tables(Connection src) throws SQLException {
        List<String> out = new ArrayList<>();
        try (ResultSet r = src.getMetaData().getTables(null, "public", "%", new String[]{"TABLE", "BASE TABLE"})) {
            while (r.next()) {
                String t = r.getString("TABLE_NAME").toLowerCase(Locale.ROOT);
                if (!t.equals("flyway_schema_history")) out.add(t);
            }
        }
        Collections.sort(out);
        return out;
    }

    /** Parents before children, using the target's foreign keys. */
    private static List<String> fkOrder(Connection dst, List<String> tables) throws SQLException {
        Map<String, Set<String>> parents = new HashMap<>();
        for (String t : tables) {
            Set<String> p = new HashSet<>();
            try (ResultSet r = dst.getMetaData().getImportedKeys(null, null, t)) {
                while (r.next()) {
                    String pt = r.getString("PKTABLE_NAME").toLowerCase(Locale.ROOT);
                    if (!pt.equals(t) && tables.contains(pt)) p.add(pt);
                }
            }
            parents.put(t, p);
        }
        List<String> out = new ArrayList<>();
        Set<String> done = new HashSet<>();
        while (out.size() < tables.size()) {
            boolean progress = false;
            for (String t : tables) {
                if (done.contains(t) || !done.containsAll(parents.get(t))) continue;
                out.add(t); done.add(t); progress = true;
            }
            if (!progress) throw new IllegalStateException("Circular foreign keys between: " + tables.stream().filter(t -> !done.contains(t)).toList());
        }
        return out;
    }

    private static long count(Connection c, String table) throws SQLException {
        try (Statement s = c.createStatement(); ResultSet r = s.executeQuery("SELECT COUNT(*) FROM " + table)) {
            r.next();
            return r.getLong(1);
        }
    }

    private static void emptyAll(Connection dst, List<String> ordered, boolean postgres) throws SQLException {
        try (Statement s = dst.createStatement()) {
            if (postgres) s.execute("TRUNCATE TABLE " + String.join(", ", ordered) + " RESTART IDENTITY CASCADE");
            else {
                List<String> reverse = new ArrayList<>(ordered);
                Collections.reverse(reverse);
                for (String t : reverse) s.execute("DELETE FROM " + t);
            }
        }
    }

    private static long copy(Connection src, Connection dst, String table) throws SQLException {
        List<String> cols = new ArrayList<>();
        try (ResultSet r = dst.getMetaData().getColumns(null, null, table, "%")) {
            while (r.next()) cols.add(r.getString("COLUMN_NAME").toLowerCase(Locale.ROOT));
        }
        Set<String> srcCols = new HashSet<>();
        try (ResultSet r = src.getMetaData().getColumns(null, "public", table, "%")) {
            while (r.next()) srcCols.add(r.getString("COLUMN_NAME").toLowerCase(Locale.ROOT));
        }
        cols.retainAll(srcCols);
        if (cols.isEmpty()) return 0;
        String list = String.join(", ", cols);
        String order = cols.contains("id") ? " ORDER BY id" : "";
        String insert = "INSERT INTO " + table + " (" + list + ") VALUES (" + String.join(", ", Collections.nCopies(cols.size(), "?")) + ")";
        long n = 0;
        try (Statement s = src.createStatement();
             ResultSet r = s.executeQuery("SELECT " + list + " FROM " + table + order);
             PreparedStatement ps = dst.prepareStatement(insert)) {
            ResultSetMetaData md = r.getMetaData();
            while (r.next()) {
                for (int i = 1; i <= cols.size(); i++) {
                    Object v = r.getObject(i);
                    if (v == null) ps.setNull(i, md.getColumnType(i));
                    else if (v instanceof Clob clob) ps.setString(i, clob.getSubString(1, (int) clob.length()));
                    else ps.setObject(i, v);
                }
                ps.addBatch();
                if (++n % 500 == 0) ps.executeBatch();
            }
            ps.executeBatch();
        }
        return n;
    }

    /** Move each id counter past the highest copied id, so new records don't collide. */
    private static void resetIds(Connection dst, List<String> ordered, boolean postgres) throws SQLException {
        for (String t : ordered) {
            boolean hasId = false;
            try (ResultSet r = dst.getMetaData().getColumns(null, null, t, "id")) { hasId = r.next(); }
            if (!hasId) continue;
            long max;
            try (Statement s = dst.createStatement(); ResultSet r = s.executeQuery("SELECT COALESCE(MAX(id), 0) FROM " + t)) { r.next(); max = r.getLong(1); }
            try (Statement s = dst.createStatement()) {
                if (postgres) {
                    try (ResultSet r = s.executeQuery("SELECT pg_get_serial_sequence('" + t + "', 'id')")) {
                        if (!r.next() || r.getString(1) == null) continue;
                    }
                    s.execute("SELECT setval(pg_get_serial_sequence('" + t + "', 'id'), " + Math.max(1, max) + ", " + (max > 0) + ")");
                } else {
                    s.execute("ALTER TABLE " + t + " ALTER COLUMN id RESTART WITH " + (max + 1));
                }
            }
        }
    }
}
