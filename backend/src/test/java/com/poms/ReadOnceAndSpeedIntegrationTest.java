package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.config.ResponseTimes;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.Project;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.repository.ProjectRepository;
import com.poms.repository.SystemSettingRepository;
import com.poms.domain.SystemSetting;
import com.poms.security.ClientVisibility;
import org.hibernate.SessionFactory;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.TransactionDefinition;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.context.WebApplicationContext;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Whole tables read once per read-only transaction (ReadOnce), and the response times administrators see. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-readonce-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-",
        "spring.jpa.properties.hibernate.generate_statistics=true"
})
class ReadOnceAndSpeedIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ResponseTimes times;
    @Autowired ObjectMapper json;
    @Autowired ProjectRepository projects;
    @Autowired SystemSettingRepository settings;
    @Autowired PlatformTransactionManager tx;
    @Autowired JdbcTemplate jdbc;
    @Autowired AppUserRepository users;
    @Autowired jakarta.persistence.EntityManagerFactory emf;
    MockMvc mvc;

    @BeforeEach
    void setUp() { mvc = MockMvcBuilders.webAppContextSetup(context).addFilters(times).apply(springSecurity()).build(); }

    private TransactionTemplate in(boolean readOnly, int propagation) {
        TransactionTemplate t = new TransactionTemplate(tx);
        t.setReadOnly(readOnly);
        t.setPropagationBehavior(propagation);
        return t;
    }
    private TransactionTemplate reading() { return in(true, TransactionDefinition.PROPAGATION_REQUIRED); }
    /** A user as signed in: their permissions are read again on every request. */
    private RequestPostProcessor as(String name, Permission p) {
        AppUser u = users.findByUsername(name).orElseGet(() -> new AppUser(name, "QA " + name, "{noop}x", UserRole.CUSTOM));
        u.setPermissionSet(java.util.EnumSet.of(p));
        u.setMustChangePassword(false);
        users.save(u);
        return user(name).authorities(new SimpleGrantedAuthority(p.authority()));
    }
    private long queries(Runnable work) {
        var s = emf.unwrap(SessionFactory.class).getStatistics();
        s.clear();
        work.run();
        return s.getPrepareStatementCount();
    }

    @Test
    void aTableIsReadOncePerReadOnlyTransactionAndEachCallerGetsItsOwnList() {
        assertThat(queries(() -> reading().executeWithoutResult(t -> {
            var a = settings.findAll();
            int n = a.size();
            a.add(new SystemSetting("only.in.this.list", "x"));
            assertThat(settings.findAll()).hasSize(n);
        }))).isEqualTo(1);
        // nothing is kept after it
        assertThat(queries(() -> { settings.findAll(); settings.findAll(); })).isEqualTo(2);
    }

    @Test
    void whatIsBeingSavedIsAlwaysReadFresh() {
        in(false, TransactionDefinition.PROPAGATION_REQUIRED).executeWithoutResult(t -> {
            int n = settings.findAll().size();
            settings.save(new SystemSetting("test.read-once", "x"));
            assertThat(settings.findAll()).hasSize(n + 1);
            t.setRollbackOnly();
        });
        // a transaction of its own inside a reading one starts without the lists of the outer one
        reading().executeWithoutResult(t -> {
            int n = settings.findAll().size();
            int inner = in(true, TransactionDefinition.PROPAGATION_REQUIRES_NEW).execute(x -> { jdbc.update("INSERT INTO system_settings (setting_key, setting_value) VALUES ('test.inner', 'x')"); return settings.findAll().size(); });
            assertThat(inner).isEqualTo(n + 1);
            assertThat(settings.findAll()).hasSize(n);
        });
        jdbc.update("DELETE FROM system_settings WHERE setting_key = 'test.inner'");
    }

    /** The list kept is the whole one: what a user may not see is taken out for them each time, whoever asked first. */
    @Test
    void hiddenClientsStayHiddenWhateverWasReadBefore() {
        jdbc.update("UPDATE clients SET restricted = TRUE WHERE id = (SELECT MIN(client_id) FROM projects)");
        SecurityContextHolder.getContext().setAuthentication(UsernamePasswordAuthenticationToken.authenticated("nobody-special", null, List.of(new SimpleGrantedAuthority("PERM_SEE_PROJECTS"))));
        try {
            reading().executeWithoutResult(t -> {
                int all = ClientVisibility.unrestricted(projects::findAll).size();
                int seen = projects.findAll().size();
                assertThat(seen).isLessThan(all);
                assertThat(ClientVisibility.unrestricted(projects::findAll).size()).isEqualTo(all);
                assertThat(projects.findAll()).hasSize(seen);
            });
            reading().executeWithoutResult(t -> {   // the other way round
                int seen = projects.findAll().size();
                assertThat(ClientVisibility.unrestricted(projects::findAll).size()).isGreaterThan(seen);
            });
        } finally {
            SecurityContextHolder.clearContext();
            jdbc.update("UPDATE clients SET restricted = FALSE");
        }
    }

    @Test
    void onlyAdministratorsSeeResponseTimesAndNoSearchOrRecordIsInThem() throws Exception {
        var admin = as("qa-admin", Permission.ADMIN);
        mvc.perform(get("/api/system/speed")).andExpect(status().isUnauthorized());
        mvc.perform(get("/actuator/metrics")).andExpect(r -> assertThat(r.getResponse().getContentAsString()).doesNotContain("http.server.requests"));
        mvc.perform(get("/api/employees/1").param("q", "Private Name").with(admin)).andReturn();
        mvc.perform(get("/api/no-such-thing-4711").with(admin)).andReturn();
        JsonNode r = json.readTree(mvc.perform(get("/api/system/speed").with(admin)).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        List<String> kinds = r.get("requests").findValuesAsText("request");
        assertThat(kinds).contains("GET /api/employees/{id}", "Refused or unknown address");
        assertThat(r.toString()).doesNotContain("Private Name", "4711", "/api/employees/1");
        assertThat(r.get("all").get("count").asLong()).isGreaterThanOrEqualTo(3);
    }

    @Test
    void someoneWhoIsNotAnAdministratorIsRefused() throws Exception {
        mvc.perform(get("/api/system/speed").with(as("qa-viewer", Permission.SEE_DASHBOARD))).andExpect(status().isForbidden());
    }

    @Test
    void theYearOfTheRevenueCardReadsEachTableOnce() throws Exception {
        var admin = as("qa-admin", Permission.ADMIN);
        long n = queries(() -> { try {
            mvc.perform(get("/api/dashboard/money").with(admin)).andExpect(status().isOk());
        } catch (Exception e) { throw new IllegalStateException(e); } });
        assertThat(n).as("statements for the revenue card").isLessThan(30);
    }
}
