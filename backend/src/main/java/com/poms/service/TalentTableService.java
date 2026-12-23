package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.AppUser;
import com.poms.domain.Permission;
import com.poms.domain.TalentTable;
import com.poms.domain.TalentTableDefault;
import com.poms.repository.AppUserRepository;
import com.poms.repository.TalentTableDefaultRepository;
import com.poms.repository.TalentTableRepository;
import com.poms.security.ClientVisibility;
import com.poms.web.dto.TalentDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Saved set-ups of the candidate table: a user's own, and what colleagues shared with them or with everyone. */
@Service
public class TalentTableService {

    private static final int MOST = 50;

    private final TalentTableRepository tables;
    private final TalentTableDefaultRepository defaults;
    private final AppUserRepository users;
    private final ClientVisibility visibility;

    public TalentTableService(TalentTableRepository tables, TalentTableDefaultRepository defaults, AppUserRepository users, ClientVisibility visibility) {
        this.tables = tables; this.defaults = defaults; this.users = users; this.visibility = visibility;
    }

    @Transactional(readOnly = true)
    public SavedTables list() {
        AppUser me = me();
        Map<Long, AppUser> byId = users.findAll().stream().collect(Collectors.toMap(AppUser::getId, Function.identity()));
        Long first = defaults.findById(me.getId()).map(TalentTableDefault::getTableId).orElse(null);
        List<SavedTable> out = tables.findAll().stream().filter(t -> sees(me, t))
                .sorted(Comparator.comparing((TalentTable t) -> !mine(me, t)).thenComparing(TalentTable::getName, String.CASE_INSENSITIVE_ORDER))
                .map(t -> new SavedTable(t.getId(), t.getName(), t.getSetup(), mine(me, t), mine(me, t) ? null : byId.get(t.getOwnerId()).getFullName(),
                        t.isEveryone(), mine(me, t) ? List.copyOf(t.getPeople()) : List.of(), t.getId().equals(first), mine(me, t) || me.has(Permission.ADMIN) && t.isEveryone()))
                .toList();
        return new SavedTables(out, byId.values().stream().filter(u -> !u.getId().equals(me.getId()) && seesPool(u))
                .map(u -> new Colleague(u.getId(), u.getFullName())).sorted(Comparator.comparing(Colleague::fullName, String.CASE_INSENSITIVE_ORDER)).toList());
    }

    @Transactional
    public Long create(TableRequest r) {
        AppUser me = me();
        if (tables.findAll().stream().filter(t -> mine(me, t)).count() >= MOST) throw ApiException.rule("You can keep up to " + MOST + " saved tables. Delete one first.");
        TalentTable t = new TalentTable(me.getId());
        fill(me, t, r);
        return t.getId();
    }

    @Transactional
    public void update(Long id, TableRequest r) {
        AppUser me = me();
        fill(me, tables.findById(id).filter(t -> mine(me, t)).orElseThrow(TalentTableService::gone), r);
    }

    @Transactional
    public void delete(Long id) {
        AppUser me = me();
        tables.delete(tables.findById(id).filter(t -> mine(me, t) || me.has(Permission.ADMIN) && t.isEveryone()).orElseThrow(TalentTableService::gone));
    }

    /** null = start without one. */
    @Transactional
    public void startWith(Long id) {
        AppUser me = me();
        if (id == null) { defaults.findById(me.getId()).ifPresent(defaults::delete); return; }
        tables.findById(id).filter(t -> sees(me, t)).orElseThrow(TalentTableService::gone);
        defaults.save(new TalentTableDefault(me.getId(), id));
    }

    private void fill(AppUser me, TalentTable t, TableRequest r) {
        String name = r.name().trim();
        if (tables.findAll().stream().anyMatch(o -> mine(me, o) && !o.getId().equals(t.getId()) && o.getName().equalsIgnoreCase(name)))
            throw ApiException.conflict("You already have a table with this name.", Map.of("name", "You already have a table with this name"));
        Set<Long> with = new HashSet<>(r.people() == null ? List.of() : r.people());
        // whoever it was shared with before may have lost the Talent Pool since: dropped quietly; anyone else must be able to see it
        with.removeIf(id -> t.getPeople().contains(id) && users.findById(id).filter(TalentTableService::seesPool).isEmpty());
        with.remove(me.getId());
        if (!r.everyone() && users.findAllById(with).stream().filter(TalentTableService::seesPool).count() != with.size())
            throw ApiException.rule("Someone you chose can't see the Talent Pool.", Map.of("people", "Someone you chose can't see the Talent Pool"));
        t.setName(name); t.setSetup(r.setup()); t.share(r.everyone(), with);
        tables.save(t);
    }

    private static boolean mine(AppUser me, TalentTable t) { return t.getOwnerId().equals(me.getId()); }
    /** Their own; or shared with them, unless it names a client or project they can't see. */
    private boolean sees(AppUser me, TalentTable t) {
        return mine(me, t) || (t.isEveryone() || t.getPeople().contains(me.getId())) && visibility.seesText(t.getName() + " " + t.getSetup());
    }
    private static boolean seesPool(AppUser u) { return u.isEnabled() && (u.has(Permission.ADMIN) || u.has(Permission.SEE_TALENT)); }
    private AppUser me() { return users.findByUsername(AuditService.currentUser()).orElseThrow(() -> ApiException.notFound("Your account was not found.")); }
    private static ApiException gone() { return ApiException.notFound("This saved table is gone, or isn't yours to change."); }
}
