package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.AppUser;
import com.poms.domain.ProfileImage;
import com.poms.domain.ProfileImage.Kind;
import com.poms.repository.AppUserRepository;
import com.poms.repository.ProfileImageRepository;
import com.poms.repository.ProfileImageRepository.Summary;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;

/**
 * A user's own profile: name, HR code and email (set by an administrator), their pictures and stickers.
 * Everything here is looked up by the signed-in user's name: there is no way to ask for someone else's.
 */
@Service
public class ProfileService {

    public static final int MAX_STICKERS = 5;
    public static final int MAX_PHOTOS = 12;

    public record ImageDto(Long id, String kind, int width, int height, boolean cutOut, String url) {}
    public record Limits(int photos, int stickers, long maxBytes) {}
    public record ProfileDto(String username, String fullName, String hrCode, String email, String roleLabel,
                             ImageDto avatar, ImageDto cover, List<ImageDto> photos, List<ImageDto> stickers,
                             boolean festive, String festiveKey, Limits limits, String title,
                             /* given to them on top of their role */ List<com.poms.web.dto.AuthDtos.PermissionInfo> extraPermissions,
                             /* the username they picked for signing in */ String loginName) {}
    public record Picture(byte[] bytes, String contentType) {}

    private final AppUserRepository users;
    private final ProfileImageRepository images;
    private final SeasonThemeService season;
    private final AuditService audit;

    public ProfileService(AppUserRepository users, ProfileImageRepository images, SeasonThemeService season, AuditService audit) {
        this.users = users; this.images = images; this.season = season; this.audit = audit;
    }

    @Transactional(readOnly = true)
    public ProfileDto get(String username) {
        AppUser u = user(username);
        ImageDto avatar = null, cover = null;
        List<ImageDto> photos = new ArrayList<>(), stickers = new ArrayList<>();
        for (Summary s : images.summaries(u.getId())) {
            ImageDto d = new ImageDto(s.getId(), s.getKind().name(), s.getWidth(), s.getHeight(), s.isCutOut(), "/api/me/images/" + s.getId());
            switch (s.getKind()) {
                case AVATAR -> avatar = d;
                case COVER -> cover = d;
                case PHOTO -> photos.add(d);
                case STICKER -> stickers.add(d);
            }
        }
        String roleLabel = UserService.dto(u).roleLabel();
        return new ProfileDto(u.getUsername(), u.getFullName(), u.getHrCode(), u.getEmail(), roleLabel, avatar, cover,
                photos, stickers, season.activeNow(), season.shownKey(), new Limits(MAX_PHOTOS, MAX_STICKERS, ProfileImages.MAX_BYTES), u.getTitle(),
                u.getExtraPermissionSet().stream().map(UserService::info).toList(), u.getLoginName());
    }

    /** The festive design on today (null: none), where this user switched a design off this season ("system:christmas"), and whether
     *  to show them its guide: once for each design. styles: the ones they picked, "system:halloween" to "road". */
    public record FestiveDto(String key, List<String> off, boolean guide, Map<String, String> styles) {}
    public record FestiveSeen(String key) {}
    /** style: null to leave it as it is. */
    public record FestiveChoice(String where, String key, boolean on, String style) {}

    @Transactional(readOnly = true)
    public FestiveDto festive(String username) { return festive(user(username)); }

    private FestiveDto festive(AppUser u) {
        String now = "-" + season.seasonYear();
        String key = season.shownKey();
        return new FestiveDto(key, festiveOff(u).stream().filter(x -> x.endsWith(now)).map(x -> x.substring(0, x.length() - now.length())).toList(),
                key != null && !festiveSeen(u).contains(key), festiveStyles(u));
    }

    /** This user has seen the guide to a design (which icon turns it on and off): never shown to them again. */
    @Transactional
    public FestiveDto seenFestive(String username, FestiveSeen s) {
        AppUser u = user(username);
        Set<String> seen = new TreeSet<>(festiveSeen(u));
        seen.add(SeasonThemeService.Festive.of(s.key()).key);
        u.setFestiveSeen(String.join(",", seen));
        return festive(u);
    }

    private static List<String> festiveSeen(AppUser u) {
        return u.getFestiveSeen() == null || u.getFestiveSeen().isBlank() ? List.of() : List.of(u.getFestiveSeen().split(","));
    }

    /** Switches a design on or off for this user only, on the whole system or on their profile. Next season it is on again. */
    @Transactional
    public FestiveDto setFestive(String username, FestiveChoice c) {
        if (!List.of("system", "profile").contains(Objects.requireNonNullElse(c.where(), "")))
            throw ApiException.rule("Pick the system or the profile.", Map.of("where", "Unknown choice."));
        AppUser u = user(username);
        SeasonThemeService.Festive design = SeasonThemeService.Festive.of(c.key());
        if (c.style() != null) {
            if (!design.styles.contains(c.style())) throw ApiException.rule("Pick one of the " + design.title + " designs.", Map.of("style", "Unknown choice."));
            Map<String, String> styles = festiveStyles(u);
            styles.put(c.where() + ":" + design.key, c.style());
            u.setFestiveStyle(styles.entrySet().stream().map(e -> e.getKey() + ":" + e.getValue()).collect(java.util.stream.Collectors.joining(",")));
        }
        String now = "-" + season.seasonYear(), entry = c.where() + ":" + design.key + now;
        Set<String> off = new TreeSet<>(festiveOff(u));
        off.removeIf(x -> !x.endsWith(now));   // earlier seasons are over
        if (c.on()) off.remove(entry); else off.add(entry);
        u.setFestiveOff(off.isEmpty() ? null : String.join(",", off));
        return festive(u);
    }

    /** What they picked: "system:halloween" to "road". */
    private static Map<String, String> festiveStyles(AppUser u) {
        Map<String, String> out = new java.util.TreeMap<>();
        if (u.getFestiveStyle() != null) for (String x : u.getFestiveStyle().split(",")) {
            int i = x.lastIndexOf(':');
            if (i > 0) out.put(x.substring(0, i), x.substring(i + 1));
        }
        return out;
    }

    private static List<String> festiveOff(AppUser u) {
        return u.getFestiveOff() == null || u.getFestiveOff().isBlank() ? List.of() : List.of(u.getFestiveOff().split(","));
    }

    /** The id of the user's profile picture, for the top bar (null: none). */
    @Transactional(readOnly = true)
    public Long avatarId(String username) {
        return users.findByUsername(username)
                .flatMap(u -> images.summaries(u.getId()).stream().filter(s -> s.getKind() == Kind.AVATAR).findFirst())
                .map(Summary::getId).orElse(null);
    }

    @Transactional
    public ImageDto upload(String username, String kindName, byte[] bytes, boolean cutOut) {
        AppUser u = user(username);
        Kind kind = kind(kindName);
        // limits are checked before the (slower) decoding
        if (kind == Kind.STICKER && images.countByUserIdAndKind(u.getId(), kind) >= MAX_STICKERS)
            throw ApiException.rule("You already have " + MAX_STICKERS + " stickers. Remove one to add another.");
        if (kind == Kind.PHOTO && images.countByUserIdAndKind(u.getId(), kind) >= MAX_PHOTOS)
            throw ApiException.rule("You already have " + MAX_PHOTOS + " photos. Remove one to add another.");
        ProfileImages.Encoded e = ProfileImages.process(kind, bytes);
        int position = 0;
        if (kind == Kind.AVATAR || kind == Kind.COVER) {
            images.deleteAll(images.findByUserIdAndKindOrderByPositionAscIdAsc(u.getId(), kind));
            images.flush();
        } else {
            position = images.findByUserIdAndKindOrderByPositionAscIdAsc(u.getId(), kind).stream()
                    .mapToInt(ProfileImage::getPosition).max().orElse(-1) + 1;
        }
        ProfileImage saved = images.save(new ProfileImage(u.getId(), kind, e.contentType(), e.width(), e.height(),
                kind == Kind.STICKER && cutOut, position, e.bytes()));
        audit.record("PROFILE_PICTURE_ADDED", "User", u.getId(), u.getUsername(), label(kind) + " " + e.width() + "×" + e.height());
        return new ImageDto(saved.getId(), kind.name(), e.width(), e.height(), saved.isCutOut(), "/api/me/images/" + saved.getId());
    }

    @Transactional(readOnly = true)
    public Picture picture(String username, Long id) {
        ProfileImage p = own(username, id);
        return new Picture(p.getData(), p.getContentType());
    }

    @Transactional
    public void delete(String username, Long id) {
        ProfileImage p = own(username, id);
        images.delete(p);
        audit.record("PROFILE_PICTURE_REMOVED", "User", p.getUserId(), username, label(p.getKind()));
    }

    /** Puts the user's photos or stickers in the given order (ids not listed keep their place after them). */
    @Transactional
    public void reorder(String username, String kindName, List<Long> ids) {
        AppUser u = user(username);
        Kind kind = kind(kindName);
        if (kind != Kind.PHOTO && kind != Kind.STICKER) throw ApiException.rule("Only photos and stickers have an order.");
        List<ProfileImage> mine = new ArrayList<>(images.findByUserIdAndKindOrderByPositionAscIdAsc(u.getId(), kind));
        Map<Long, Integer> wanted = new HashMap<>();
        for (int i = 0; ids != null && i < ids.size(); i++) wanted.putIfAbsent(ids.get(i), i);
        mine.sort(Comparator.comparingInt((ProfileImage p) -> wanted.getOrDefault(p.getId(), Integer.MAX_VALUE)));
        for (int i = 0; i < mine.size(); i++) mine.get(i).setPosition(i);
    }

    private ProfileImage own(String username, Long id) {
        AppUser u = user(username);
        // someone else's picture is "not found", the same as one that doesn't exist
        return images.findByIdAndUserId(id, u.getId()).orElseThrow(() -> ApiException.notFound("Picture not found."));
    }

    private AppUser user(String username) {
        return users.findByUsername(username).orElseThrow(() -> ApiException.notFound("User not found."));
    }

    private static Kind kind(String name) {
        try {
            return Kind.valueOf(Objects.requireNonNullElse(name, "").trim().toUpperCase(Locale.ROOT));
        } catch (IllegalArgumentException e) {
            throw ApiException.rule("Unknown kind of picture: use AVATAR, COVER, PHOTO or STICKER.");
        }
    }

    private static String label(Kind k) {
        return switch (k) {
            case AVATAR -> "profile picture";
            case COVER -> "cover picture";
            case PHOTO -> "photo";
            case STICKER -> "sticker";
        };
    }
}
