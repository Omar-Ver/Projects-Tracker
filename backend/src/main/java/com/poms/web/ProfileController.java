package com.poms.web;

import com.poms.service.ProfileService;
import com.poms.service.ProfileService.ImageDto;
import com.poms.service.ProfileService.Picture;
import com.poms.service.ProfileService.ProfileDto;
import com.poms.service.SeasonThemeService;
import com.poms.service.SeasonThemeService.SeasonTheme;
import com.poms.service.SeasonThemeService.SeasonThemeUpdate;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;
import java.util.concurrent.TimeUnit;

/**
 * The signed-in user's own profile. Only "me": no endpoint takes another user, so nobody can open someone else's
 * profile or pictures. The festive theme switch is in Settings (administrators).
 */
@RestController
@Tag(name = "Profile", description = "Your own profile: details, pictures and stickers")
public class ProfileController {

    @org.springframework.beans.factory.annotation.Autowired private com.poms.service.UserService users;
    @org.springframework.beans.factory.annotation.Autowired private com.poms.service.PasskeyService passkeys;

    private final ProfileService profiles;
    private final SeasonThemeService season;

    public ProfileController(ProfileService profiles, SeasonThemeService season) {
        this.profiles = profiles; this.season = season;
    }

    @GetMapping("/api/me/profile")
    @Operation(summary = "Your profile: name, HR code, email, pictures, stickers and whether the festive theme is on")
    public ProfileDto profile(Authentication auth) { return profiles.get(auth.getName()); }

    @GetMapping("/api/me/festive")
    @Operation(summary = "The festive design on today, and where you switched it off for yourself")
    public ProfileService.FestiveDto festive(Authentication auth) { return profiles.festive(auth.getName()); }

    @PutMapping("/api/me/festive")
    @Operation(summary = "Switch a festive design on or off for yourself, or pick one of its styles: where = system | profile")
    public ProfileService.FestiveDto festive(@RequestBody ProfileService.FestiveChoice req, Authentication auth) { return profiles.setFestive(auth.getName(), req); }

    @PutMapping("/api/me/festive/seen")
    @Operation(summary = "You have seen the short guide to a festive design: it is not shown again")
    public ProfileService.FestiveDto festiveSeen(@RequestBody ProfileService.FestiveSeen req, Authentication auth) { return profiles.seenFestive(auth.getName(), req); }

    @PutMapping("/api/me/title")
    @Operation(summary = "Change your own title (needs the \"Own profile title\" permission)")
    public ProfileDto title(@jakarta.validation.Valid @RequestBody com.poms.web.dto.AuthDtos.TitleRequest req, Authentication auth) {
        users.setOwnTitle(auth.getName(), req.title());
        return profiles.get(auth.getName());
    }

    @PutMapping("/api/me/username")
    @Operation(summary = "Pick, change or (empty) remove your own username for signing in; your e-mail keeps working")
    public ProfileDto username(@jakarta.validation.Valid @RequestBody com.poms.web.dto.AuthDtos.LoginNameRequest req, Authentication auth) {
        users.setOwnLoginName(auth.getName(), req.loginName());
        return profiles.get(auth.getName());
    }

    @GetMapping("/api/me/passkeys")
    @Operation(summary = "Your devices with fingerprint sign-in")
    public List<com.poms.web.dto.AuthDtos.PasskeyDto> passkeys(Authentication auth) { return passkeys.list(auth.getName()); }

    @PostMapping("/api/me/passkeys/options")
    @Operation(summary = "Start adding this device's fingerprint (needs your password)")
    public com.poms.web.dto.AuthDtos.PasskeyOptions startPasskey(@jakarta.validation.Valid @RequestBody com.poms.web.dto.AuthDtos.PasskeyStart req,
                                                                 jakarta.servlet.http.HttpServletRequest request, Authentication auth) {
        return passkeys.startAdding(auth.getName(), req.password(), request);
    }

    @PostMapping("/api/me/passkeys")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Finish adding this device's fingerprint")
    public com.poms.web.dto.AuthDtos.PasskeyDto addPasskey(@jakarta.validation.Valid @RequestBody com.poms.web.dto.AuthDtos.PasskeyRegistration req,
                                                           jakarta.servlet.http.HttpServletRequest request, Authentication auth) {
        return passkeys.add(auth.getName(), req, request);
    }

    @DeleteMapping("/api/me/passkeys/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void removePasskey(@PathVariable Long id, Authentication auth) { passkeys.remove(auth.getName(), id); }

    /** The top bar's picture: 404 when there is none (the initials show instead). */
    @GetMapping("/api/me/avatar")
    public ResponseEntity<byte[]> avatar(Authentication auth) {
        Long id = profiles.avatarId(auth.getName());
        if (id == null) return ResponseEntity.notFound().build();
        Picture p = profiles.picture(auth.getName(), id);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(p.contentType()))
                .cacheControl(CacheControl.noCache().cachePrivate()).body(p.bytes());
    }

    @PostMapping(value = "/api/me/images", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Add a picture: kind = AVATAR | COVER (replace the current one) | PHOTO | STICKER (cutOut: cut out around the subject)")
    public ImageDto upload(@RequestParam String kind, @RequestParam("file") MultipartFile file,
                           @RequestParam(defaultValue = "false") boolean cutOut, Authentication auth) throws IOException {
        return profiles.upload(auth.getName(), kind, file.getBytes(), cutOut);
    }

    /** A picture's address never shows other content (a new picture gets a new id), so browsers may keep it. */
    @GetMapping("/api/me/images/{id}")
    public ResponseEntity<byte[]> image(@PathVariable Long id, Authentication auth) {
        Picture p = profiles.picture(auth.getName(), id);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(p.contentType()))
                .cacheControl(CacheControl.maxAge(365, TimeUnit.DAYS).cachePrivate().immutable()).body(p.bytes());
    }

    @DeleteMapping("/api/me/images/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id, Authentication auth) { profiles.delete(auth.getName(), id); }

    public record OrderRequest(String kind, List<Long> ids) {}

    @PutMapping("/api/me/images/order")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Reorder your photos or stickers")
    public void reorder(@RequestBody OrderRequest req, Authentication auth) { profiles.reorder(auth.getName(), req.kind(), req.ids()); }

    @GetMapping("/api/settings/season")
    @Operation(summary = "The festive profile theme: OFF, DECEMBER (every December) or SCHEDULED (from–to), and whether it is on today")
    public SeasonTheme seasonTheme() { return season.get(); }

    @PutMapping("/api/settings/season")
    @Operation(summary = "Turn the festive profile theme off, on for every December, or schedule it (administrators only)")
    public SeasonTheme updateSeasonTheme(@RequestBody SeasonThemeUpdate req) { return season.update(req); }

    @GetMapping("/api/settings/festives")
    @Operation(summary = "Every festive profile design (Christmas, Ramadan, …): its switch, its yearly days, whether it is on and shown today")
    public List<SeasonTheme> festives() { return season.all(); }

    @PutMapping("/api/settings/festives/{key}")
    @Operation(summary = "Turn a festive profile design off, on every year, or schedule it (administrators only)")
    public SeasonTheme updateFestive(@PathVariable String key, @RequestBody SeasonThemeUpdate req) {
        return season.update(SeasonThemeService.Festive.of(key), req);
    }
}
