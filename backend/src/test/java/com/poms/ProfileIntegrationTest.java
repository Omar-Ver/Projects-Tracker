package com.poms;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.domain.AppUser;
import com.poms.domain.UserRole;
import com.poms.repository.AppUserRepository;
import com.poms.service.ClockService;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import javax.imageio.ImageIO;
import java.awt.*;
import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.csrf;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.user;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** Users' own profiles: only their own, pictures re-encoded in Instagram / Facebook shapes, at most 5 stickers, the festive theme. */
@SpringBootTest(properties = {
        "spring.datasource.url=jdbc:h2:mem:poms-profile-test;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH;DB_CLOSE_DELAY=-1",
        "poms.lifecycle-cron=-"
})
class ProfileIntegrationTest {

    @Autowired WebApplicationContext context;
    @Autowired ObjectMapper json;
    @Autowired AppUserRepository users;
    @Autowired PasswordEncoder encoder;
    @Autowired ClockService clock;
    MockMvc mvc;

    @BeforeEach
    void setUp() {
        for (String[] u : new String[][]{{"qa-prof-admin", "ADMIN"}, {"qa-prof-ann", "VIEWER"}, {"qa-prof-bob", "VIEWER"}}) {
            if (users.existsByUsername(u[0])) continue;
            AppUser a = new AppUser(u[0], u[0].equals("qa-prof-ann") ? "Ann Profile" : "QA", encoder.encode("qa-pass-123"), UserRole.valueOf(u[1]));
            a.setMustChangePassword(false);
            users.save(a);
        }
        mvc = MockMvcBuilders.webAppContextSetup(context).apply(springSecurity()).defaultRequest(get("/").with(csrf())).build();
    }

    @AfterEach
    void resetClock() { TestDate.reset(clock); }

    private RequestPostProcessor as(String name) {
        AppUser u = users.findByUsername(name).orElseThrow();
        return user(name).authorities(com.poms.service.UserService.authorities(u));   // what the app gives this stored user
    }

    private JsonNode read(String body) throws Exception { return body.isEmpty() ? null : json.readTree(body); }

    private JsonNode upload(String who, String kind, byte[] bytes, boolean cutOut, int expected) throws Exception {
        MockMultipartFile file = new MockMultipartFile("file", "pic", "application/octet-stream", bytes);
        return read(mvc.perform(multipart("/api/me/images").file(file).param("kind", kind).param("cutOut", String.valueOf(cutOut)).with(as(who)))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString());
    }

    private static byte[] picture(int w, int h, String format, boolean alpha) throws Exception {
        BufferedImage img = new BufferedImage(w, h, alpha ? BufferedImage.TYPE_INT_ARGB : BufferedImage.TYPE_INT_RGB);
        Graphics2D g = img.createGraphics();
        if (!alpha) { g.setColor(new Color(30, 90, 200)); g.fillRect(0, 0, w, h); }
        g.setColor(new Color(240, 120, 40));
        g.fillOval(w / 4, h / 4, w / 2, h / 2);   // a "subject" in the middle; with alpha, the rest is see-through
        g.dispose();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        ImageIO.write(img, format, out);
        return out.toByteArray();
    }

    @Test
    void ownProfileOnlyWithInstagramAndFacebookShapesAndFiveStickers() throws Exception {
        // an administrator records the HR code and email; the user sees them on their own profile
        long annId = users.findByUsername("qa-prof-ann").orElseThrow().getId();
        String role = users.findByUsername("qa-prof-ann").orElseThrow().getRole().name();
        mvc.perform(put("/api/users/" + annId).with(as("qa-prof-admin")).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("fullName", "Ann Profile", "role", role, "permissions", List.of("SEE_DASHBOARD"),
                        "enabled", true, "hrCode", "HR-0042", "email", "ann.profile@example.test")))).andExpect(status().isOk());
        JsonNode me = read(mvc.perform(get("/api/me/profile").with(as("qa-prof-ann"))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(me.get("fullName").asText()).isEqualTo("Ann Profile");
        assertThat(me.get("hrCode").asText()).isEqualTo("HR-0042");
        assertThat(me.get("email").asText()).isEqualTo("ann.profile@example.test");
        assertThat(me.get("avatar").isNull()).isTrue();
        // a bad email is refused
        mvc.perform(put("/api/users/" + annId).with(as("qa-prof-admin")).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("fullName", "Ann Profile", "role", role, "permissions", List.of("SEE_DASHBOARD"),
                        "enabled", true, "email", "not-an-email")))).andExpect(status().is4xxClientError());

        // profile picture: square only; re-encoded as a JPEG of at most 720 × 720
        upload("qa-prof-ann", "AVATAR", picture(400, 300, "png", false), false, 422);
        upload("qa-prof-ann", "AVATAR", picture(100, 100, "png", false), false, 422);
        JsonNode avatar = upload("qa-prof-ann", "AVATAR", picture(1500, 1500, "png", false), false, 201);
        assertThat(avatar.get("width").asInt()).isEqualTo(720);
        byte[] stored = mvc.perform(get(avatar.get("url").asText()).with(as("qa-prof-ann"))).andExpect(status().isOk())
                .andReturn().getResponse().getContentAsByteArray();
        assertThat(stored[0] & 0xff).isEqualTo(0xFF);   // JPEG
        assertThat(ImageIO.read(new ByteArrayInputStream(stored)).getWidth()).isEqualTo(720);
        // a new one replaces it
        JsonNode avatar2 = upload("qa-prof-ann", "AVATAR", picture(600, 600, "jpg", false), false, 201);
        mvc.perform(get(avatar.get("url").asText()).with(as("qa-prof-ann"))).andExpect(status().isNotFound());
        mvc.perform(get("/api/me/avatar").with(as("qa-prof-ann"))).andExpect(status().isOk());
        mvc.perform(get("/api/me/avatar").with(as("qa-prof-bob"))).andExpect(status().isNotFound());

        // nobody else can see or remove Ann's pictures: there is no way to name another user, and her picture ids are "not found" for them
        mvc.perform(get(avatar2.get("url").asText()).with(as("qa-prof-bob"))).andExpect(status().isNotFound());
        mvc.perform(get(avatar2.get("url").asText()).with(as("qa-prof-admin"))).andExpect(status().isNotFound());
        mvc.perform(delete(avatar2.get("url").asText()).with(as("qa-prof-bob"))).andExpect(status().isNotFound());
        mvc.perform(get(avatar2.get("url").asText())).andExpect(status().isUnauthorized());
        JsonNode bob = read(mvc.perform(get("/api/me/profile").with(as("qa-prof-bob"))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(bob.get("username").asText()).isEqualTo("qa-prof-bob");
        assertThat(bob.get("avatar").isNull()).isTrue();

        // cover: Facebook's 820 × 312 shape
        upload("qa-prof-ann", "COVER", picture(1000, 1000, "png", false), false, 422);
        JsonNode cover = upload("qa-prof-ann", "COVER", picture(1640, 624, "jpg", false), false, 201);
        assertThat(cover.get("width").asInt()).isEqualTo(1640);
        // photos: Instagram's square, 4:5 and 1.91:1, at most 1080 wide
        JsonNode portrait = upload("qa-prof-ann", "PHOTO", picture(2160, 2700, "jpg", false), false, 201);
        assertThat(portrait.get("width").asInt()).isEqualTo(1080);
        assertThat(portrait.get("height").asInt()).isEqualTo(1350);
        upload("qa-prof-ann", "PHOTO", picture(1000, 523, "png", false), false, 201);
        upload("qa-prof-ann", "PHOTO", picture(1000, 700, "png", false), false, 422);
        // not a picture at all
        upload("qa-prof-ann", "PHOTO", "<svg xmlns='http://www.w3.org/2000/svg'/>".getBytes(), false, 422);

        // stickers: PNG, see-through edges trimmed so it hugs the subject; at most five
        JsonNode first = upload("qa-prof-ann", "STICKER", picture(800, 800, "png", true), true, 201);
        assertThat(first.get("cutOut").asBoolean()).isTrue();
        assertThat(first.get("width").asInt()).isBetween(398, 402);   // the circle in the middle, not the empty square around it
        byte[] sticker = mvc.perform(get(first.get("url").asText()).with(as("qa-prof-ann"))).andReturn().getResponse().getContentAsByteArray();
        assertThat(new String(sticker, 1, 3)).isEqualTo("PNG");
        assertThat(ImageIO.read(new ByteArrayInputStream(sticker)).getColorModel().hasAlpha()).isTrue();
        upload("qa-prof-ann", "STICKER", picture(600, 600, "jpg", false), false, 201);   // the full picture
        for (int i = 0; i < 3; i++) upload("qa-prof-ann", "STICKER", picture(300, 300, "png", true), true, 201);
        upload("qa-prof-ann", "STICKER", picture(300, 300, "png", true), true, 422);
        me = read(mvc.perform(get("/api/me/profile").with(as("qa-prof-ann"))).andReturn().getResponse().getContentAsString());
        assertThat(me.get("stickers")).hasSize(5);
        assertThat(me.get("photos")).hasSize(2);
        assertThat(me.get("cover").get("id").asLong()).isEqualTo(cover.get("id").asLong());
        // reorder: the last sticker first
        List<Long> ids = new java.util.ArrayList<>();
        me.get("stickers").forEach(s -> ids.add(s.get("id").asLong()));
        java.util.Collections.reverse(ids);
        mvc.perform(put("/api/me/images/order").with(as("qa-prof-ann")).contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(Map.of("kind", "STICKER", "ids", ids)))).andExpect(status().isNoContent());
        me = read(mvc.perform(get("/api/me/profile").with(as("qa-prof-ann"))).andReturn().getResponse().getContentAsString());
        assertThat(me.get("stickers").get(0).get("id").asLong()).isEqualTo(ids.get(0));
        // removing one makes room again
        mvc.perform(delete("/api/me/images/" + first.get("id").asLong()).with(as("qa-prof-ann"))).andExpect(status().isNoContent());
        upload("qa-prof-ann", "STICKER", picture(300, 300, "png", true), true, 201);
    }

    @Test
    void festiveThemeIsOffUntilAnAdministratorTurnsItOnOrSchedulesIt() throws Exception {
        JsonNode t = read(mvc.perform(get("/api/settings/season").with(as("qa-prof-ann"))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(t.get("mode").asText()).isEqualTo("OFF");
        assertThat(festive("qa-prof-ann")).isFalse();
        // only administrators change it
        mvc.perform(put("/api/settings/season").with(as("qa-prof-ann")).contentType(MediaType.APPLICATION_JSON)
                .content("{\"mode\":\"DECEMBER\"}")).andExpect(status().isForbidden());
        season("{\"mode\":\"DECEMBER\"}", 200);

        TestDate.set(clock, LocalDate.of(2026, 12, 10));
        assertThat(festive("qa-prof-ann")).isTrue();
        TestDate.set(clock, LocalDate.of(2027, 1, 2));
        assertThat(festive("qa-prof-ann")).isFalse();

        // scheduled: on between the two days, both included
        season("{\"mode\":\"SCHEDULED\",\"from\":\"2026-12-20\",\"to\":\"2027-01-07\"}", 200);
        TestDate.set(clock, LocalDate.of(2026, 12, 19));
        assertThat(festive("qa-prof-ann")).isFalse();
        TestDate.set(clock, LocalDate.of(2027, 1, 7));
        assertThat(festive("qa-prof-ann")).isTrue();
        season("{\"mode\":\"SCHEDULED\",\"from\":\"2026-12-20\",\"to\":\"2026-12-01\"}", 422);
        season("{\"mode\":\"SCHEDULED\"}", 422);
        season("{\"mode\":\"ALWAYS\"}", 422);

        season("{\"mode\":\"OFF\"}", 200);
        assertThat(festive("qa-prof-ann")).isFalse();
    }

    @Test
    void ramadanIsASecondFestiveDesignWithItsOwnSwitch() throws Exception {
        JsonNode all = read(mvc.perform(get("/api/settings/festives").with(as("qa-prof-admin"))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString());
        assertThat(all.findValuesAsText("key")).containsExactly("christmas", "ramadan", "halloween");
        mvc.perform(put("/api/settings/festives/ramadan").with(as("qa-prof-ann")).contentType(MediaType.APPLICATION_JSON)
                .content("{\"mode\":\"RAMADAN\"}")).andExpect(status().isForbidden());
        mvc.perform(put("/api/settings/festives/diwali").with(as("qa-prof-admin")).contentType(MediaType.APPLICATION_JSON)
                .content("{\"mode\":\"OFF\"}")).andExpect(status().isNotFound());
        festive("ramadan", "{\"mode\":\"DECEMBER\"}", 422);   // Christmas's yearly mode is not Ramadan's

        // every Ramadan: the whole Hijri month, found by the server
        festive("ramadan", "{\"mode\":\"RAMADAN\"}", 200);
        TestDate.set(clock, LocalDate.of(2026, 12, 10));
        JsonNode r = read(mvc.perform(get("/api/settings/festives").with(as("qa-prof-admin"))).andReturn().getResponse().getContentAsString()).get(1);
        LocalDate first = LocalDate.parse(r.get("yearlyFrom").asText()), last = LocalDate.parse(r.get("yearlyTo").asText());
        assertThat(first).isEqualTo(LocalDate.from(java.time.chrono.HijrahDate.of(1448, 9, 1)));
        assertThat(last).isAfter(first.plusDays(27)).isBefore(first.plusDays(30));
        assertThat(shown("qa-prof-ann")).isNull();
        TestDate.set(clock, first.minusDays(1));
        assertThat(shown("qa-prof-ann")).isNull();
        TestDate.set(clock, first);
        assertThat(shown("qa-prof-ann")).isEqualTo("ramadan");
        TestDate.set(clock, last);
        assertThat(shown("qa-prof-ann")).isEqualTo("ramadan");
        TestDate.set(clock, last.plusDays(1));
        assertThat(shown("qa-prof-ann")).isNull();

        // both on the same day: a scheduled design wins over a yearly one
        season("{\"mode\":\"DECEMBER\"}", 200);
        festive("ramadan", "{\"mode\":\"SCHEDULED\",\"from\":\"2026-12-05\",\"to\":\"2026-12-15\"}", 200);
        TestDate.set(clock, LocalDate.of(2026, 12, 10));
        assertThat(shown("qa-prof-ann")).isEqualTo("ramadan");
        TestDate.set(clock, LocalDate.of(2026, 12, 20));
        assertThat(shown("qa-prof-ann")).isEqualTo("christmas");

        season("{\"mode\":\"OFF\"}", 200);
        festive("ramadan", "{\"mode\":\"OFF\"}", 200);
        assertThat(shown("qa-prof-ann")).isNull();
    }

    @Test
    void eachUserSwitchesTheFestiveLookOffForThemselvesOnTheSystemAndOnTheirProfile() throws Exception {
        TestDate.set(clock, LocalDate.of(2026, 12, 10));
        season("{\"mode\":\"DECEMBER\"}", 200);
        assertThat(look("qa-prof-ann", null, 200).toString()).isEqualTo("{\"key\":\"christmas\",\"off\":[],\"guide\":true,\"styles\":{}}");
        look("qa-prof-ann", "{\"where\":\"system\",\"key\":\"christmas\",\"on\":false}", 200);
        assertThat(look("qa-prof-ann", null, 200).get("off").toString()).isEqualTo("[\"system:christmas\"]");
        assertThat(look("qa-prof-admin", null, 200).get("off")).isEmpty();   // only for that user
        assertThat(look("qa-prof-ann", "{\"where\":\"profile\",\"key\":\"christmas\",\"on\":false}", 200).get("off")).hasSize(2);
        assertThat(look("qa-prof-ann", "{\"where\":\"system\",\"key\":\"christmas\",\"on\":true}", 200).get("off").toString()).isEqualTo("[\"profile:christmas\"]");
        look("qa-prof-ann", "{\"where\":\"elsewhere\",\"key\":\"christmas\",\"on\":false}", 422);
        look("qa-prof-ann", "{\"where\":\"system\",\"key\":\"diwali\",\"on\":false}", 404);
        // still off after New Year, on again the next season
        TestDate.set(clock, LocalDate.of(2027, 1, 3));
        assertThat(look("qa-prof-ann", null, 200).get("off")).hasSize(1);
        TestDate.set(clock, LocalDate.of(2027, 12, 3));
        assertThat(look("qa-prof-ann", null, 200).get("off")).isEmpty();
        season("{\"mode\":\"OFF\"}", 200);
        assertThat(look("qa-prof-ann", null, 200).get("key").isNull()).isTrue();
        look("qa-prof-ann", "{\"where\":\"profile\",\"key\":\"christmas\",\"on\":true}", 200);
    }

    @Test
    void theGuideToAFestiveDesignIsShownToEachUserOnce() throws Exception {
        TestDate.set(clock, LocalDate.of(2026, 12, 10));
        season("{\"mode\":\"DECEMBER\"}", 200);
        assertThat(look("qa-prof-bob", null, 200).get("guide").asBoolean()).isTrue();
        // switching the look off is not the same as having seen the guide
        assertThat(look("qa-prof-bob", "{\"where\":\"system\",\"key\":\"christmas\",\"on\":false}", 200).get("guide").asBoolean()).isTrue();
        assertThat(seen("qa-prof-bob", "christmas", 200).get("guide").asBoolean()).isFalse();
        assertThat(seen("qa-prof-bob", "christmas", 200).get("guide").asBoolean()).isFalse();
        assertThat(look("qa-prof-bob", null, 200).get("off")).hasSize(1);
        assertThat(look("qa-prof-admin", null, 200).get("guide").asBoolean()).isTrue();   // only for that user
        seen("qa-prof-bob", "diwali", 404);
        // not next year either, but a design they have not met yet has its own
        TestDate.set(clock, LocalDate.of(2027, 12, 3));
        assertThat(look("qa-prof-bob", null, 200).get("guide").asBoolean()).isFalse();
        season("{\"mode\":\"OFF\"}", 200);
        festive("ramadan", "{\"mode\":\"SCHEDULED\",\"from\":\"2027-12-01\",\"to\":\"2027-12-10\"}", 200);
        assertThat(look("qa-prof-bob", null, 200).get("guide").asBoolean()).isTrue();
        festive("ramadan", "{\"mode\":\"OFF\"}", 200);
        assertThat(look("qa-prof-bob", null, 200).get("guide").asBoolean()).isFalse();   // nothing on today
    }

    @Test
    void halloweenIsOnEveryOctoberAndEachUserPicksTheirOwnDesignOfIt() throws Exception {
        for (var day : List.of(LocalDate.of(2027, 10, 1), LocalDate.of(2027, 10, 31))) { TestDate.set(clock, day); assertThat(shown("qa-prof-ann")).isEqualTo("halloween"); }
        for (var day : List.of(LocalDate.of(2027, 9, 30), LocalDate.of(2027, 11, 1))) { TestDate.set(clock, day); assertThat(shown("qa-prof-ann")).isNull(); }
        TestDate.set(clock, LocalDate.of(2027, 10, 10));
        assertThat(look("qa-prof-ann", null, 200).get("styles")).isEmpty();
        assertThat(look("qa-prof-ann", "{\"where\":\"system\",\"key\":\"halloween\",\"on\":true,\"style\":\"road\"}", 200).get("styles").toString()).isEqualTo("{\"system:halloween\":\"road\"}");
        assertThat(look("qa-prof-ann", "{\"where\":\"profile\",\"key\":\"halloween\",\"on\":true,\"style\":\"lake\"}", 200).get("styles").toString())
                .isEqualTo("{\"profile:halloween\":\"lake\",\"system:halloween\":\"road\"}");
        assertThat(look("qa-prof-admin", null, 200).get("styles")).isEmpty();   // only for that user
        // switching it off keeps the choice, for when it comes back on
        JsonNode off = look("qa-prof-ann", "{\"where\":\"system\",\"key\":\"halloween\",\"on\":false}", 200);
        assertThat(off.get("off").toString()).isEqualTo("[\"system:halloween\"]");
        assertThat(off.get("styles").get("system:halloween").asText()).isEqualTo("road");
        look("qa-prof-ann", "{\"where\":\"system\",\"key\":\"halloween\",\"on\":true,\"style\":\"castle\"}", 422);
        look("qa-prof-ann", "{\"where\":\"system\",\"key\":\"christmas\",\"on\":true,\"style\":\"road\"}", 422);   // Christmas has one look
        // next year: on again, the same design
        TestDate.set(clock, LocalDate.of(2028, 10, 10));
        JsonNode next = look("qa-prof-ann", null, 200);
        assertThat(next.get("off")).isEmpty();
        assertThat(next.get("styles").get("system:halloween").asText()).isEqualTo("road");
        // an administrator can switch the whole season off
        festive("halloween", "{\"mode\":\"OFF\"}", 200);
        assertThat(shown("qa-prof-ann")).isNull();
        festive("halloween", "{\"mode\":\"OCTOBER\"}", 200);
    }

    private JsonNode seen(String who, String key, int expected) throws Exception {
        return read(mvc.perform(put("/api/me/festive/seen").with(as(who)).contentType(MediaType.APPLICATION_JSON).content("{\"key\":\"" + key + "\"}"))
                .andExpect(status().is(expected)).andReturn().getResponse().getContentAsString());
    }

    /** Reads (body null) or changes a user's own festive choice. */
    private JsonNode look(String who, String body, int expected) throws Exception {
        var req = body == null ? get("/api/me/festive") : put("/api/me/festive").contentType(MediaType.APPLICATION_JSON).content(body);
        return read(mvc.perform(req.with(as(who))).andExpect(status().is(expected)).andReturn().getResponse().getContentAsString());
    }

    @Test
    void theSignInPageIsToldWhichFestiveIsOnBeforeAnyoneSignsIn() throws Exception {
        TestDate.set(clock, LocalDate.of(2026, 12, 10));
        season("{\"mode\":\"DECEMBER\"}", 200);
        assertThat(signInPage()).isEqualTo("christmas");
        season("{\"mode\":\"OFF\"}", 200);
        assertThat(signInPage()).isEmpty();
        festive("ramadan", "{\"mode\":\"SCHEDULED\",\"from\":\"2026-12-05\",\"to\":\"2026-12-15\"}", 200);
        assertThat(signInPage()).isEqualTo("ramadan");
        TestDate.set(clock, LocalDate.of(2026, 12, 16));   // it goes away by itself
        assertThat(signInPage()).isEmpty();
    }

    private String signInPage() throws Exception {
        return read(mvc.perform(get("/api/settings/public")).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("festive").asText();
    }

    private String shown(String who) throws Exception {
        JsonNode k = read(mvc.perform(get("/api/me/profile").with(as(who))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString()).get("festiveKey");
        return k == null || k.isNull() ? null : k.asText();
    }

    private void festive(String key, String body, int expected) throws Exception {
        mvc.perform(put("/api/settings/festives/" + key).with(as("qa-prof-admin")).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().is(expected));
    }

    private boolean festive(String who) throws Exception {
        return read(mvc.perform(get("/api/me/profile").with(as(who))).andExpect(status().isOk()).andReturn().getResponse().getContentAsString())
                .get("festive").asBoolean();
    }

    private void season(String body, int expected) throws Exception {
        mvc.perform(put("/api/settings/season").with(as("qa-prof-admin")).contentType(MediaType.APPLICATION_JSON).content(body))
                .andExpect(status().is(expected));
    }
}
