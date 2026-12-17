package db.migration;

import org.flywaydb.core.api.migration.BaseJavaMigration;
import org.flywaydb.core.api.migration.Context;

import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * One-time clean-up: titles such as "Junior Backend Developer" or "AI and Automation Sr Specialist" carry the level
 * in the title. The level word (Junior / Jr / Senior / Sr) is taken out of the title and put in the seniority field
 * ("Backend Developer" + Junior). A seniority already set is kept. Titles with both levels, or that would be left
 * empty, are not touched. Written in Java so it runs the same on PostgreSQL and H2.
 */
public class V42__Seniority_out_of_titles extends BaseJavaMigration {

    private static final Pattern LEVEL = Pattern.compile("(?i)(?<![\\p{L}\\p{N}])(senior|junior|sr|jr)\\.?(?![\\p{L}\\p{N}])");

    /** The title without its level word and the level, or null when nothing should change. */
    public static String[] split(String title) {
        if (title == null) return null;
        Matcher m = LEVEL.matcher(title);
        Set<String> levels = new LinkedHashSet<>();
        while (m.find()) levels.add(m.group(1).toLowerCase().startsWith("s") ? "Senior" : "Junior");
        if (levels.size() != 1) return null;
        String rest = LEVEL.matcher(title).replaceAll(" ").replaceAll("\\s{2,}", " ").trim()
                .replaceAll("^[\\s\\-–|,/]+", "").replaceAll("[\\s\\-–|,/]+$", "").trim();
        if (rest.isEmpty()) return null;
        return new String[] { rest, levels.iterator().next() };
    }

    @Override
    public void migrate(Context context) throws Exception {
        var c = context.getConnection();
        try (Statement s = c.createStatement();
             ResultSet rs = s.executeQuery("SELECT id, job_role, seniority FROM employees");
             PreparedStatement up = c.prepareStatement("UPDATE employees SET job_role = ?, seniority = ? WHERE id = ?")) {
            while (rs.next()) {
                String[] parts = split(rs.getString(2));
                if (parts == null) continue;
                String current = rs.getString(3);
                up.setString(1, parts[0]);
                up.setString(2, current == null || current.isBlank() ? parts[1] : current);
                up.setLong(3, rs.getLong(1));
                up.addBatch();
            }
            up.executeBatch();
        }
    }
}
