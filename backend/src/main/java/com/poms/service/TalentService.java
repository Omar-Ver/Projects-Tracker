package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.domain.TalentApplication.Status;
import com.poms.domain.TalentFile.Purpose;
import com.poms.repository.*;
import com.poms.security.Access;
import com.poms.security.ClientVisibility;
import com.poms.web.dto.EmployeeDtos.CreateEmployeeRequest;
import com.poms.web.dto.EmployeeDtos.EmployeeDetail;
import com.poms.web.dto.SettingsDtos.SettingsDto;
import com.poms.web.dto.TalentDtos.*;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZoneId;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

/**
 * The Talent Pool. Only decisions are stored (on a position, rejected, accepted...); whether they still count is read from
 * the position: an application on a position that was filled or cancelled is simply over, and its candidate is free again.
 * Accepting reserves the position; it is filled when the hiring form is saved ({@link #hire}). They stay in the pool, waiting to
 * join, until the vanishing time (Settings) of their joining day.
 */
@Service
public class TalentService {

    private static final Logger log = LoggerFactory.getLogger(TalentService.class);
    /** Discarded candidates are deleted for good after this many real days. */
    static final int KEEP_DISCARDED_DAYS = 30;
    /** Whoever hasn't opened the pool for longer than this isn't shown that old farewell any more. */
    private static final int FAREWELL_DAYS = 90;
    private static final String TYPE = "Talent";

    private final TalentCandidateRepository candidates;
    private final TalentApplicationRepository applications;
    private final TalentFileRepository files;
    private final TalentPictureRepository pictures;
    private final EmployeePictureRepository employeePictures;
    private final VacantPositionRepository vacancies;
    private final EmployeeService employees;
    private final AttachmentService attachments;
    private final ResumeParserService resumes;
    private final SettingsService settings;
    private final ClockService clock;
    private final AuditService audit;
    private final EntityManager em;
    private final TalentFarewellRepository farewells;
    private final AppUserRepository users;

    public TalentService(TalentCandidateRepository candidates, TalentApplicationRepository applications, TalentFileRepository files,
                         TalentPictureRepository pictures, EmployeePictureRepository employeePictures, VacantPositionRepository vacancies,
                         EmployeeService employees, AttachmentService attachments, ResumeParserService resumes, SettingsService settings,
                         ClockService clock, AuditService audit, EntityManager em,
                         TalentFarewellRepository farewells, AppUserRepository users) {
        this.farewells = farewells; this.users = users;
        this.candidates = candidates; this.applications = applications; this.files = files; this.pictures = pictures;
        this.employeePictures = employeePictures; this.vacancies = vacancies; this.employees = employees; this.attachments = attachments;
        this.resumes = resumes; this.settings = settings; this.clock = clock; this.audit = audit; this.em = em;
    }

    // ================================================================== the board

    @Transactional(readOnly = true)
    public Board board() {
        LocalDate today = clock.today();
        LocalDateTime now = now();
        Map<Long, Waiting> waiting = waiting(), farewell = farewells(waiting, now);
        boolean watches = Access.can(Permission.SEE_TALENT_FAREWELL);
        // open ones, those whose candidate is still to join and, for whoever may watch, those about to say goodbye
        List<VacantPosition> seen = vacancies.findAllWithDetails();
        List<Long> goodbye = seen.stream().map(VacantPosition::getId).filter(farewell::containsKey).toList();
        List<VacantPosition> live = seen.stream().filter(v -> v.getStatus().isLive() || stays(waiting.get(v.getId()), now) || watches && farewell.containsKey(v.getId())).toList();
        Set<Long> visible = live.stream().map(VacantPosition::getId).collect(Collectors.toSet());
        Set<Long> allLive = allLive();
        Map<Long, List<TalentApplication>> apps = applications.findAll().stream().collect(Collectors.groupingBy(TalentApplication::getCandidateId));
        Map<Long, List<TalentFileRepository.Row>> byCandidate = files.findAllByOrderByIdAsc().stream().collect(Collectors.groupingBy(TalentFileRepository.Row::getCandidateId));
        Map<Long, TalentApplication> accepted = new HashMap<>();
        List<TalentCandidate> pool = new ArrayList<>(candidates.findByHiredEmployeeIsNullOrderByIdAsc());
        for (TalentCandidate c : pool) if (c.getDiscardedAt() == null) for (TalentApplication a : apps.getOrDefault(c.getId(), List.of())) if (a.getStatus() == Status.ACCEPTED) accepted.put(a.getVacancyId(), a);
        waiting.forEach((vid, w) -> { if (visible.contains(vid)) { accepted.put(vid, w.app()); pool.add(w.person()); } });
        List<Candidate> people = pool.stream()
                .filter(c -> !hidden(c, apps.getOrDefault(c.getId(), List.of()), visible, allLive))
                .map(c -> dto(c, apps.getOrDefault(c.getId(), List.of()), byCandidate.getOrDefault(c.getId(), List.of()), visible, today)).toList();
        SettingsDto s = settings.get();
        return new Board(live.stream().sorted(Comparator.comparing(VacantPosition::getId)).map(v -> position(v, today, joining(accepted.get(v.getId()), waiting.get(v.getId()), now))).toList(), people,
                new Rules(s.talentMandatory(), s.talentPositionDays(), s.talentCandidateDays(), KEEP_DISCARDED_DAYS, s.talentVanishTime()), s.currency(), goodbye, watches);
    }

    // ================================================================== accepted, until they join

    /** Hired from the pool for a position. vanishAt: when their globe leaves; null while the joining date isn't known. */
    private record Waiting(TalentApplication app, TalentCandidate person, Employee employee, LocalDateTime vanishAt) {}

    /** The app's date (which may be simulated) with the real time of day. */
    private LocalDateTime now() { return clock.today().atTime(LocalTime.now()); }

    private LocalDateTime vanishAt(LocalDate joins) { return joins == null ? null : joins.atTime(LocalTime.parse(settings.get().talentVanishTime())); }

    /** By position: who was hired from the pool and has not joined yet, or joined recently. */
    private Map<Long, Waiting> waiting() {
        Map<Long, Waiting> out = new LinkedHashMap<>();
        for (Object[] r : applications.joining(clock.today().minusDays(FAREWELL_DAYS), Instant.now().minus(Duration.ofDays(FAREWELL_DAYS)))) {
            TalentApplication a = (TalentApplication) r[0];
            Employee e = (Employee) r[2];
            out.put(a.getVacancyId(), new Waiting(a, (TalentCandidate) r[1], e, vanishAt(DtoMapper.hire(e))));
        }
        return out;
    }

    private static boolean stays(Waiting w, LocalDateTime now) { return w != null && (w.vanishAt() == null || now.isBefore(w.vanishAt())); }

    /** Those who joined, that the signed-in user hasn't been shown. Not what happened before their account existed. */
    private Map<Long, Waiting> farewells(Map<Long, Waiting> waiting, LocalDateTime now) {
        AppUser me = users.findByUsername(AuditService.currentUser()).orElse(null);
        if (me == null) return Map.of();
        Set<Long> seen = farewells.findByUserId(me.getId()).stream().map(TalentFarewell::getApplicationId).collect(Collectors.toSet());
        Map<Long, Waiting> out = new LinkedHashMap<>();
        waiting.forEach((vid, w) -> {
            if (!stays(w, now) && !seen.contains(w.app().getId()) && (!w.app().getHiredAt().isBefore(me.getCreatedAt()) || !w.vanishAt().atZone(ZoneId.systemDefault()).toInstant().isBefore(me.getCreatedAt()))) out.put(vid, w);
        });
        return out;
    }

    private Joining joining(TalentApplication a, Waiting w, LocalDateTime now) {
        if (a == null) return null;
        LocalDateTime at = w != null ? w.vanishAt() : vanishAt(a.getJoinDate());
        return new Joining(w != null, at == null ? null : at.toLocalDate(), a.isMoreOpen(), a.getMoreReason(),
                at == null ? null : Duration.between(now, at).toSeconds(), w != null && !stays(w, now));
    }

    @Transactional
    public void farewellsSeen(List<Long> vacancyIds) {
        AppUser me = users.findByUsername(AuditService.currentUser()).orElseThrow(() -> ApiException.notFound("Your account was not found."));
        Map<Long, Waiting> mine = farewells(waiting(), now());
        for (Long vid : new LinkedHashSet<>(vacancyIds)) {
            Waiting w = mine.get(vid);
            if (w != null && vacancies.findById(vid).isPresent()) farewells.save(new TalentFarewell(me.getId(), w.app().getId()));
        }
    }

    /** Set, change or clear the day they join: a note on the acceptance until they are onboarded, then their hiring date itself. */
    @Transactional
    public void joinDate(Long id, Long vacancyId, LocalDate date) {
        VacantPosition v = position(vacancyId);
        Waiting w = joiner(id, vacancyId);
        if (w == null) {
            TalentCandidate c = find(id);
            TalentApplication a = on(c, v);
            if (a.getStatus() != Status.ACCEPTED) throw ApiException.rule("They aren't accepted for " + v.getCode() + ".");
            if (Objects.equals(a.getJoinDate(), date)) return;
            a.setJoinDate(date);
        } else {
            if (Objects.equals(DtoMapper.hire(w.employee()), date)) return;
            employees.moveHireDate(w.employee().getId(), date);
        }
        audit.record("TALENT_JOIN_DATE", TYPE, id, code(id), "Joining " + v.getCode() + ": " + (date == null ? "date not known yet" : date));
    }

    @Transactional
    public void more(Long id, Long vacancyId, MoreRequest r) {
        VacantPosition v = position(vacancyId);
        Waiting w = joiner(id, vacancyId);
        TalentApplication a = w != null ? w.app() : on(find(id), v);
        if (a.getStatus() != Status.ACCEPTED) throw ApiException.rule("They aren't accepted for " + v.getCode() + ".");
        String why = blank(r.reason());
        if (a.isMoreOpen() == r.open() && Objects.equals(a.getMoreReason(), r.open() ? why : null)) return;
        a.openToMore(r.open(), why);
        audit.record("TALENT_MORE", TYPE, id, code(id), v.getCode() + (r.open() ? " takes more candidates although someone is accepted" + (why == null ? "" : ": " + why) : " takes no more candidates"));
    }

    private String code(Long id) { return candidates.findById(id).map(TalentCandidate::getCode).orElse(null); }

    /** Hired for this position and still to join; null = not hired yet. */
    private Waiting joiner(Long id, Long vacancyId) {
        Waiting w = waiting().get(vacancyId);
        if (w == null || !w.person().getId().equals(id)) return null;
        if (!stays(w, now())) throw ApiException.rule("They have already joined.");
        return w;
    }

    private static Position position(VacantPosition v, LocalDate today, Joining joining) {
        Project p = v.effectiveProject();
        return new Position(v.getId(), v.getCode(), v.getRole(), p == null ? null : p.getId(), p == null ? null : p.getName(),
                v.getStatus() == VacancyStatus.ON_HOLD, v.getVacatedBy() != null, !v.hasPo(), v.getAvailableFrom(), DtoMapper.daysOpen(v, today),
                v.getTeam(), p == null ? null : p.getClientName(), Access.seesBudget() ? v.getPositionBudget() : null, v.level(), joining);
    }

    private Candidate dto(TalentCandidate c, List<TalentApplication> apps, List<TalentFileRepository.Row> fs, Set<Long> visible, LocalDate today) {
        boolean contacts = Access.seesContacts() || Access.can(Permission.TALENT_EDIT), salary = Access.seesSalary() || Access.can(Permission.TALENT_EDIT);
        return new Candidate(c.getId(), c.getCode(), c.getFullName(), c.getRole(), contacts ? c.getEmail() : null, contacts ? c.getPhone() : null,
                c.getExperienceYears(), skills(c.getSkills()), c.getLinkedin(), c.getPictureAt(), assessment(c.getTech()), assessment(c.getHr()),
                c.getPipelineTitle(), c.getAvailableFrom(),
                c.getDiscardedAt() == null ? null : (int) Math.max(0, KEEP_DISCARDED_DAYS - Duration.between(c.getDiscardedAt(), Instant.now()).toDays()),
                // only on positions they can see that are still open; taken off or left ones are over
                apps.stream().filter(a -> visible.contains(a.getVacancyId()) && a.getStatus() != Status.LEFT && a.getStatus() != Status.CLOSED)
                        .map(a -> new Application(a.getVacancyId(), a.getStatus().name(), a.getReason(), days(a.getSince(), today), a.getClientStatus(),
                                day(a.getSince()), a.getStatus() == Status.REJECTED ? day(a.getDecidedAt()) : today)).toList(),
                fs.stream().map(f -> new File(f.getId(), f.getPurpose().name(), f.getKind().name(), f.getFileName(), f.getContentType(), f.getSizeBytes(), f.getUploadedBy(), f.getUploadedAt())).toList(),
                salary ? c.getExpectedSalary() : null, Objects.equals(c.getCreatedBy(), AuditService.currentUser()), c.getSeniority(),
                c.getHiredEmployee() != null, c.getHiredEmployee() != null && Access.can(Permission.SEE_EMPLOYEES) ? c.getHiredEmployee().getId() : null);
    }

    private static int days(Instant from, LocalDate today) {
        return (int) Math.max(0, ChronoUnit.DAYS.between(day(from), today));
    }
    private static LocalDate day(Instant at) { return at == null ? null : LocalDate.ofInstant(at, ZoneId.systemDefault()); }

    private static Assessment assessment(TalentCandidate.Assessment a) {
        return a == null || a.getResult() == null ? null : new Assessment(a.getResult(), a.getScore(), a.getNotes(), a.getBy(), a.getAt());
    }

    private static List<String> skills(String s) {
        return s == null ? List.of() : Arrays.stream(s.split("[,;\\n]")).map(String::trim).filter(x -> !x.isEmpty()).toList();
    }

    /** Every open or on-hold position and those whose candidate is still to join, the ones hidden from the signed-in user included. */
    private Set<Long> allLive() {
        LocalDateTime now = now();
        Set<Long> out = ClientVisibility.unrestricted(() -> vacancies.findAllWithDetails()).stream().filter(v -> v.getStatus().isLive())
                .map(VacantPosition::getId).collect(Collectors.toCollection(HashSet::new));
        waiting().forEach((vid, w) -> { if (stays(w, now)) out.add(vid); });
        return out;
    }

    /** Only in the running for (or accepted on) positions of clients hidden from this user: not shown, rather than looking free. */
    private static boolean hidden(TalentCandidate c, List<TalentApplication> apps, Set<Long> visible, Set<Long> allLive) {
        if (c.getDiscardedAt() != null) return false;
        List<Long> on = apps.stream().filter(a -> (a.getStatus() == Status.IN || a.getStatus() == Status.ACCEPTED) && allLive.contains(a.getVacancyId()))
                .map(TalentApplication::getVacancyId).toList();
        boolean acceptedElsewhere = apps.stream().anyMatch(a -> a.getStatus() == Status.ACCEPTED && allLive.contains(a.getVacancyId()) && !visible.contains(a.getVacancyId()));
        return acceptedElsewhere || (!on.isEmpty() && on.stream().noneMatch(visible::contains));
    }

    // ================================================================== adding and changing

    /** Reads a CV for a new candidate. Nothing is saved. */
    @Transactional(readOnly = true)
    public ReadCv read(String fileName, byte[] data) {
        var cv = resumes.parse(fileName, data, null);
        TalentCandidate k = known(cv.email(), cv.phone(), cv.linkedin(), null);
        // whoever can't see employees is told that it is one, not who
        if (!Access.can(Permission.SEE_EMPLOYEES) && !cv.conflicts().isEmpty()) {
            Map<String, String> plain = new LinkedHashMap<>();
            cv.conflicts().keySet().forEach(f -> plain.put(f, "This " + ("email".equals(f) ? "e-mail" : f) + " belongs to someone who works, or worked, here. Ask whoever adds employees."));
            cv = new com.poms.web.dto.SystemDtos.ParsedResume(cv.fileName(), cv.fullName(), cv.email(), cv.phone(), cv.role(), cv.experienceYears(), cv.skills(), cv.textPreview(), plain, cv.warnings(), cv.experienceNote(), cv.linkedin());
        }
        return new ReadCv(cv, k == null || isHidden(k) ? null : new Known(k.getId(), k.getFullName(), k.getDiscardedAt() != null));
    }

    @Transactional
    public Long create(CandidateRequest r) {
        // no position: they wait in the pipeline, where the assessments may still come later
        boolean later = r.vacancyIds() == null || r.vacancyIds().isEmpty();
        if (!later && settings.get().talentMandatory() && (!given(r.tech()) || !given(r.hr())))
            throw ApiException.rule("Both assessments are mandatory.", Map.of("tech", "The technical interview and HR assessment are mandatory. Add both results."));
        TalentCandidate c = new TalentCandidate(r.fullName().trim(), AuditService.currentUser());
        apply(c, r);
        c.setTech(assess(r.tech(), null));
        c.setHr(assess(r.hr(), null));
        candidates.saveAndFlush(c);
        if (later) {
            c.setPipelineTitle(blank(r.pipelineTitle()) == null ? family(c.getRole()) : r.pipelineTitle().trim());
            c.setAvailableFrom(r.availableFrom());
        }
        audit.record("TALENT_ADDED", TYPE, c.getId(), c.getCode(), later ? "Added to the pipeline, for later" : "Added to the Talent Pool");
        if (!later) putOn(c, r.vacancyIds(), false);
        return c.getId();
    }

    @Transactional
    public void update(Long id, CandidateRequest r) {
        TalentCandidate c = find(id);
        apply(c, r);
        assessments(c, r);
        audit.record("TALENT_UPDATED", TYPE, id, c.getCode(), "Details updated");
    }

    private void assessments(TalentCandidate c, CandidateRequest r) {
        c.setTech(assess(r.tech(), c.getTech()));
        c.setHr(assess(r.hr(), c.getHr()));
    }

    private static boolean given(AssessmentRequest a) { return a != null && a.result() != null; }

    /** What was given; the same as before keeps who gave it and when. */
    private static TalentCandidate.Assessment assess(AssessmentRequest a, TalentCandidate.Assessment before) {
        if (!given(a)) return null;
        String notes = blank(a.notes());
        if (before != null && a.result().equals(before.getResult()) && Objects.equals(a.score(), before.getScore()) && Objects.equals(notes, before.getNotes())) return before;
        return new TalentCandidate.Assessment(a.result(), a.score(), notes, AuditService.currentUser());
    }

    private void apply(TalentCandidate c, CandidateRequest r) {
        String email = blank(r.email()), phone = Phones.entered(c.getPhone(), r.phone()), li = LinkedIn.required(r.linkedin());
        TalentCandidate k = known(email, phone, li, c.getId());
        if (k != null) throw ApiException.conflict("Already in the Talent Pool.", Map.of("duplicate", isHidden(k)
                ? "Someone with this e-mail, phone or LinkedIn profile is already in the pool, for a position you can't see."
                : k.getDiscardedAt() != null ? k.getFullName() + " was discarded before. Restore them from the Pipeline instead of adding them again."
                : k.getFullName() + " is already in the pool with this e-mail, phone or LinkedIn profile. Add them to more positions from their bubble."));
        c.setFullName(r.fullName().trim());
        c.setRole(blank(r.role()));
        c.setEmail(email, email == null ? null : Normalizer.email(email));
        c.setPhone(phone, phone == null ? null : Normalizer.phone(phone));
        c.setExperienceYears(r.experienceYears());
        c.setSkills(blank(r.skills()));
        c.setLinkedin(li);
        c.setExpectedSalary(r.expectedSalary());
        c.setSeniority(blank(r.seniority()));
    }

    /** Someone in the pool (not hired) with the same e-mail, phone or LinkedIn profile. */
    private TalentCandidate known(String email, String phone, String linkedin, Long except) {
        String e = blank(email) == null ? null : Normalizer.email(email), p = blank(phone) == null ? null : Normalizer.phone(phone), l = LinkedIn.clean(linkedin);
        return candidates.findByHiredEmployeeIsNullOrderByIdAsc().stream().filter(c -> !c.getId().equals(except))
                .filter(c -> (e != null && e.equals(c.getEmailNormalized())) || (p != null && p.length() >= 7 && p.equals(c.getPhoneNormalized()))
                        || (l != null && l.equalsIgnoreCase(c.getLinkedin()))).findFirst().orElse(null);
    }

    // ================================================================== positions

    @Transactional
    public void assign(Long id, List<Long> vacancyIds, boolean undo) {
        TalentCandidate c = find(id);
        if (c.getDiscardedAt() != null) throw ApiException.rule("They were discarded: restore them first.");
        if (acceptedOn(id) != null) throw ApiException.rule(c.getFullName() + " is accepted for a position. Undo that first.");
        putOn(c, vacancyIds, undo);
    }

    private void putOn(TalentCandidate c, List<Long> vacancyIds, boolean undo) {
        List<String> on = new ArrayList<>();
        for (Long vid : new LinkedHashSet<>(vacancyIds)) {
            VacantPosition v = position(vid);
            Waiting w = waiting().get(vid);
            boolean toJoin = stays(w, now());   // filled, but its candidate is still to join: only the exception below counts
            if (!toJoin) v = open(vid, undo);
            TalentApplication got = toJoin ? w.app() : accepted(vid);
            if (got != null && !got.isMoreOpen()) throw ApiException.rule("Someone is already accepted for " + v.getCode() + ".");
            TalentApplication a = applications.findByCandidateIdAndVacancyId(c.getId(), vid).orElse(null);
            if (a == null) applications.save(new TalentApplication(c.getId(), vid));
            else if (a.getStatus() == Status.IN) continue;
            else {
                if (a.getStatus() == Status.REJECTED && !Access.can(Permission.TALENT_DECIDE))
                    throw ApiException.rule(c.getFullName() + " was rejected for " + v.getCode() + ": only someone who decides on candidates can bring them back.");
                a.reopen(undo);
            }
            on.add(v.getCode());
        }
        if (!on.isEmpty()) audit.record("TALENT_ON_POSITION", TYPE, c.getId(), c.getCode(), "Added to " + String.join(", ", on));
    }

    @Transactional
    public void clientStatus(Long id, Long vacancyId, String status) {
        TalentCandidate c = find(id);
        VacantPosition v = position(vacancyId);
        TalentApplication a = on(c, v);
        String s = blank(status);
        if (Objects.equals(s, a.getClientStatus())) return;
        a.setClientStatus(s);
        audit.record("TALENT_CLIENT_STATUS", TYPE, id, c.getCode(), v.getCode() + ", client: " + (s == null ? "cleared" : s));
    }

    /** Takes them off a position; with no other left they wait in the pipeline. */
    @Transactional
    public void remove(Long id, List<Long> vacancyIds) {
        TalentCandidate c = find(id);
        for (Long vid : vacancyIds) {
            VacantPosition v = position(vid);
            TalentApplication a = on(c, v);
            if (a.getStatus() == Status.REJECTED || a.getStatus() == Status.ACCEPTED) throw ApiException.rule("A decision was already made for " + v.getCode() + ".");
            a.decide(Status.LEFT, null, AuditService.currentUser());
            if (c.getPipelineTitle() == null) c.setPipelineTitle(family(c.getRole() == null ? v.getRole() : c.getRole()));
            audit.record("TALENT_OFF_POSITION", TYPE, id, c.getCode(), "Taken off " + v.getCode());
        }
    }

    /**
     * Added by mistake: off every position and out of the pool, kept with the discarded ones so it can be put right.
     * Not a way around deciding: without that permission, only for those one added oneself and nobody decided on yet.
     */
    @Transactional
    public void addedByMistake(Long id) {
        TalentCandidate c = find(id);
        if (c.getDiscardedAt() != null) return;
        String by = AuditService.currentUser();
        if (acceptedOn(id) != null) throw ApiException.rule("They are accepted for a position. Undo that first.");
        List<TalentApplication> all = applications.findByCandidateId(id);
        if (!Access.can(Permission.TALENT_DECIDE) && (!Objects.equals(c.getCreatedBy(), by) || all.stream().anyMatch(a -> a.getStatus() == Status.REJECTED)))
            throw ApiException.rule("Only whoever added them, before any decision, or someone who decides on candidates can take them out of the pool.");
        Set<Long> live = allLive();
        for (TalentApplication a : all) {
            if (a.getStatus() != Status.IN || !live.contains(a.getVacancyId())) continue;
            position(a.getVacancyId());   // one this user can't see: refused, and nothing changes
            a.decide(Status.LEFT, null, by);
        }
        if (c.getPipelineTitle() == null) c.setPipelineTitle(family(c.getRole()));
        c.discard(by);
        audit.record("TALENT_REMOVED", TYPE, id, c.getCode(), "Added by mistake: taken out of the pool, deleted for good after " + KEEP_DISCARDED_DAYS + " days");
    }

    @Transactional
    public void pipeline(Long id, PipelineRequest r) {
        TalentCandidate c = find(id);
        c.setPipelineTitle(blank(r.title()));
        c.setAvailableFrom(r.availableFrom());
        audit.record("TALENT_PIPELINE", TYPE, id, c.getCode(), "Pipeline: " + (c.getPipelineTitle() == null ? "their own title" : c.getPipelineTitle())
                + (r.availableFrom() == null ? "" : ", available from " + r.availableFrom()));
    }

    // ================================================================== deciding

    @Transactional
    public void reject(Long id, RejectRequest r) {
        TalentCandidate c = find(id);
        String why = blank(r.reason()), by = AuditService.currentUser();
        List<String> from = new ArrayList<>();
        for (Long vid : new LinkedHashSet<>(r.vacancyIds())) {
            VacantPosition v = position(vid);
            TalentApplication a = on(c, v);
            if (a.getStatus() == Status.ACCEPTED) throw ApiException.rule("They are accepted for " + v.getCode() + ". Undo that first.");
            a.decide(Status.REJECTED, why, by);
            from.add(v.getCode());
        }
        audit.record("TALENT_REJECTED", TYPE, id, c.getCode(), "Rejected for " + String.join(", ", from) + (why == null ? "" : ": " + why));
        // still in the running somewhere (also where this user can't see it): nothing more to decide
        if (stillIn(id)) return;
        if ("DISCARD".equals(r.then())) {
            c.discard(by);
            audit.record("TALENT_DISCARDED", TYPE, id, c.getCode(), "Discarded: deleted for good after " + KEEP_DISCARDED_DAYS + " days");
        } else pipeline(id, new PipelineRequest(r.title() == null ? c.getPipelineTitle() : r.title(), r.availableFrom()));
    }

    /** Undo of a rejection (and of the discard that came with it). */
    @Transactional
    public void unreject(Long id, List<Long> vacancyIds) {
        TalentCandidate c = find(id);
        c.restore();
        for (Long vid : vacancyIds) {
            TalentApplication a = on(c, position(vid));
            if (a.getStatus() == Status.REJECTED) a.reopen(true);
        }
        audit.record("TALENT_REJECTION_UNDONE", TYPE, id, c.getCode(), "Rejection undone");
    }

    @Transactional
    public void accept(Long id, Long vacancyId) {
        TalentCandidate c = find(id);
        VacantPosition v = open(vacancyId, false);
        em.lock(v, LockModeType.PESSIMISTIC_WRITE);   // two people accepting for the same position: one after the other
        em.lock(c, LockModeType.OPTIMISTIC_FORCE_INCREMENT);
        TalentApplication a = on(c, v);
        if (a.getStatus() != Status.IN) throw ApiException.rule(c.getFullName() + " is no longer in the running for " + v.getCode() + ".");
        if (accepted(vacancyId) != null) throw ApiException.rule("Someone is already accepted for " + v.getCode() + ".");
        if (acceptedOn(id) != null) throw ApiException.rule(c.getFullName() + " is already accepted for another position.");
        if (settings.get().talentMandatory()) {
            List<String> miss = new ArrayList<>();
            if (c.getTech() == null || !c.getTech().passed()) miss.add("technical interview");
            if (c.getHr() == null || !c.getHr().passed()) miss.add("HR assessment");
            if (!miss.isEmpty()) throw ApiException.rule("Not ready to accept yet.", Map.of("assessments", c.getFullName() + " needs a passed " + String.join(" and ", miss) + " first."));
        }
        String by = AuditService.currentUser();
        a.decide(Status.ACCEPTED, null, by);
        // off every other position, the ones this user can't see included (without naming them)
        for (TalentApplication o : applications.findByCandidateId(id)) if (o.getStatus() == Status.IN) o.closeFor(a.getId(), by);
        audit.record("TALENT_ACCEPTED", TYPE, id, c.getCode(), "Accepted for " + v.getCode());
    }

    /** Back in the running, there and on every position the acceptance took them off. */
    @Transactional
    public void unaccept(Long id, Long vacancyId) {
        TalentCandidate c = find(id);
        VacantPosition v = position(vacancyId);
        TalentApplication a = on(c, v);
        if (a.getStatus() != Status.ACCEPTED) throw ApiException.rule("They aren't accepted for " + v.getCode() + ".");
        for (TalentApplication o : applications.findByClosedBy(a.getId())) o.reopen(true);
        a.reopen(true);
        audit.record("TALENT_ACCEPTANCE_UNDONE", TYPE, id, c.getCode(), "No longer accepted for " + v.getCode());
    }

    @Transactional
    public void discard(Long id) {
        TalentCandidate c = find(id);
        if (acceptedOn(id) != null) throw ApiException.rule("They are accepted for a position. Undo that first.");
        if (stillIn(id)) throw ApiException.rule("They are still in the running for a position. Reject them there first.");
        c.discard(AuditService.currentUser());
        audit.record("TALENT_DISCARDED", TYPE, id, c.getCode(), "Discarded: deleted for good after " + KEEP_DISCARDED_DAYS + " days");
    }

    @Transactional
    public void restore(Long id) {
        TalentCandidate c = find(id);
        c.restore();
        audit.record("TALENT_RESTORED", TYPE, id, c.getCode(), "Restored");
    }

    /** Deletes a discarded candidate now: details, CV, attachments and picture. */
    @Transactional
    public void delete(Long id) {
        TalentCandidate c = find(id);
        if (c.getDiscardedAt() == null) throw ApiException.rule("Discard them first.");
        candidates.delete(c);
        audit.record("TALENT_DELETED", TYPE, id, c.getCode(), "Deleted for good");
    }

    /**
     * Counted in real days on purpose: moving the simulated system date must never delete anyone.
     */
    @Scheduled(cron = "${poms.lifecycle-cron:0 5 0 * * *}")
    @Transactional
    public void purgeDiscarded() {
        List<TalentCandidate> old = candidates.findByDiscardedAtBefore(Instant.now().minus(Duration.ofDays(KEEP_DISCARDED_DAYS)));
        for (TalentCandidate c : old) {
            candidates.delete(c);
            audit.recordSystem("TALENT_DELETED", TYPE, c.getId(), c.getCode(), "Discarded " + KEEP_DISCARDED_DAYS + " days ago: deleted for good");
        }
        if (!old.isEmpty()) log.info("Talent Pool: {} discarded candidate(s) deleted for good", old.size());
    }

    // ================================================================== hiring

    /** What the hiring form starts from; only for someone accepted for a position the user can see. */
    @Transactional(readOnly = true)
    public HirePrefill prefill(Long id) {
        TalentCandidate c = find(id);
        TalentApplication a = acceptedOn(id);
        if (a == null) throw ApiException.rule(c.getFullName() + " isn't accepted for a position.");
        return new HirePrefill(id, a.getVacancyId(), c.getFullName(), c.getEmail(), c.getPhone(), c.getRole(), c.getExperienceYears(), c.getSkills(), c.getLinkedin(),
                files.findFirstByCandidateIdAndPurposeOrderByIdDesc(id, Purpose.CV).map(TalentFile::getFileName).orElse(null),
                Access.seesSalary() ? c.getExpectedSalary() : null,
                c.getSeniority() != null ? c.getSeniority() : vacancies.findById(a.getVacancyId()).map(VacantPosition::level).orElse(null), a.getJoinDate());
    }

    /** Adding an employee; when they come from the pool, they are linked and their CV, picture and LinkedIn profile go with them. */
    @Transactional
    public EmployeeDetail hire(CreateEmployeeRequest req) {
        if (req.talentCandidateId() == null) return employees.create(req);
        TalentCandidate c = find(req.talentCandidateId());
        TalentApplication a = acceptedOn(c.getId());
        if (a == null) throw ApiException.rule(c.getFullName() + " isn't accepted for a position any more.", Map.of("allocation", "Accept them in the Talent Pool first."));
        if (!a.getVacancyId().equals(req.vacancyId()))
            throw ApiException.rule("Another position was chosen.", Map.of("allocation", c.getFullName() + " was accepted for POS-" + String.format("%04d", a.getVacancyId())
                    + ". Choose that position, or change the decision in the Talent Pool."));
        Long id = employees.create(req).id();
        Employee e = em.find(Employee.class, id);
        c.setHiredEmployee(e);
        a.setHiredAt(Instant.now());
        if (req.linkedin() == null) e.setLinkedin(c.getLinkedin());   // the form shows it: what was typed or emptied there counts
        // whoever hires may not see salaries: it still goes along (someone who sees it decided what to save)
        if (e.getMonthlySalary() == null && !Access.seesSalary()) e.setMonthlySalary(c.getExpectedSalary());
        pictures.findById(c.getId()).ifPresent(p -> {
            employeePictures.save(new EmployeePicture(id, p.getContentType(), p.getData()));
            e.setPictureAt(Instant.now());
        });
        files.findFirstByCandidateIdAndPurposeOrderByIdDesc(c.getId(), Purpose.CV)
                .filter(f -> f.getKind() == EmployeeAttachment.Kind.PDF || f.getKind() == EmployeeAttachment.Kind.WORD)
                .ifPresent(f -> {
                    attachments.addResumeCv(id, f.getFileName(), f.getData());
                    if (req.linkedin() == null && e.getLinkedin() == null) e.setLinkedin(ResumeParserService.linkedin(f.getFileName(), f.getData()));
                });
        audit.record("TALENT_HIRED", TYPE, c.getId(), c.getCode(), "Hired as " + e.getEmployeeId() + " for POS-" + String.format("%04d", a.getVacancyId()));
        em.flush();
        // they came with these: not "updated" since they were added
        em.createNativeQuery("DELETE FROM employee_field_updates WHERE employee_id = :id AND field IN ('linkedin', 'pictureAt', 'monthlySalary')").setParameter("id", id).executeUpdate();
        return employees.get(id);
    }

    // ================================================================== files and picture

    @Transactional
    public void addFile(Long id, Purpose purpose, String name, byte[] data) {
        TalentCandidate c = find(id);
        AttachmentService.Checked f = AttachmentService.check(name, data);
        if (purpose == Purpose.CV) {
            if (f.kind() == EmployeeAttachment.Kind.EMAIL) throw ApiException.rule("An e-mail can't be the CV.");
            files.deleteAll(files.findByCandidateIdAndPurpose(id, Purpose.CV));   // one CV: a newer one replaces it
        }
        files.save(new TalentFile(id, purpose, f.kind(), f.name(), f.contentType(), AuditService.currentUser(), data));
        audit.record("TALENT_FILE_ADDED", TYPE, id, c.getCode(), switch (purpose) { case CV -> "CV added"; case TECH -> "Technical interview: file added"; case HR -> "HR assessment: file added"; });
    }

    @Transactional
    public void removeFile(Long id, Long fileId) {
        TalentCandidate c = find(id);
        files.delete(file(id, fileId));
        audit.record("TALENT_FILE_REMOVED", TYPE, id, c.getCode(), "File removed");
    }

    /** One of their files, once it is certain this user may see the candidate. */
    @Transactional(readOnly = true)
    public AttachmentService.FileOut download(Long id, Long fileId) {
        look(id);
        TalentFile f = file(id, fileId);
        return new AttachmentService.FileOut(f.getFileName(), f.getContentType(), f.getData(), f.getKind() == EmployeeAttachment.Kind.PDF || f.getKind() == EmployeeAttachment.Kind.IMAGE);
    }

    private TalentFile file(Long id, Long fileId) { return files.findByIdAndCandidateId(fileId, id).orElseThrow(() -> ApiException.notFound("File not found.")); }

    @Transactional
    public void setPicture(Long id, byte[] data) {
        TalentCandidate c = find(id);
        ProfileImages.Encoded p = ProfileImages.process(ProfileImage.Kind.AVATAR, data);
        pictures.save(new TalentPicture(id, p.contentType(), p.bytes()));
        c.setPictureAt(Instant.now());
        audit.record("TALENT_PICTURE", TYPE, id, c.getCode(), "Picture set");
    }

    @Transactional
    public void removePicture(Long id) {
        TalentCandidate c = find(id);
        if (c.getPictureAt() == null) return;
        pictures.deleteById(id);
        c.setPictureAt(null);
        audit.record("TALENT_PICTURE", TYPE, id, c.getCode(), "Picture removed");
    }

    @Transactional(readOnly = true)
    public TalentPicture picture(Long id) {
        look(id);
        return pictures.findById(id).orElseThrow(() -> ApiException.notFound("No picture."));
    }

    @Transactional(readOnly = true)
    public List<com.poms.web.dto.SettingsDtos.AuditDto> history(Long id) {
        look(id);
        return audit.history(TYPE, id);
    }

    // ================================================================== helpers

    /** A candidate who is still in the pool and whom this user may see. */
    private TalentCandidate find(Long id) {
        TalentCandidate c = candidates.findById(id).filter(x -> x.getHiredEmployee() == null).orElseThrow(() -> ApiException.notFound("Candidate not found."));
        if (isHidden(c)) throw ApiException.notFound("Candidate not found.");
        return c;
    }

    /** To read only: also someone hired whose position still shows here, until its farewell was seen. */
    private void look(Long id) {
        TalentCandidate c = candidates.findById(id).orElseThrow(() -> ApiException.notFound("Candidate not found."));
        if (c.getHiredEmployee() == null) { find(id); return; }
        LocalDateTime now = now();
        Map<Long, Waiting> all = waiting(), bye = Access.can(Permission.SEE_TALENT_FAREWELL) ? farewells(all, now) : Map.of();
        if (all.entrySet().stream().noneMatch(x -> x.getValue().person().getId().equals(id) && (stays(x.getValue(), now) || bye.containsKey(x.getKey())) && vacancies.findById(x.getKey()).isPresent()))
            throw ApiException.notFound("Candidate not found.");
    }

    private boolean isHidden(TalentCandidate c) {
        Set<Long> visible = vacancies.findAllWithDetails().stream().map(VacantPosition::getId).collect(Collectors.toSet());
        return hidden(c, applications.findByCandidateId(c.getId()), visible, allLive());
    }

    /** Hidden positions are "not found" here (the repository leaves them out). */
    private VacantPosition position(Long id) {
        return vacancies.findById(id).orElseThrow(() -> ApiException.notFound("Position not found."));
    }

    private VacantPosition open(Long id, boolean alsoOnHold) {
        VacantPosition v = position(id);
        if (v.getStatus() == VacancyStatus.ON_HOLD && !alsoOnHold) throw ApiException.rule(v.getCode() + " is on hold: resume it first.");
        if (!v.getStatus().isLive()) throw ApiException.rule(v.getCode() + " is no longer open.");
        return v;
    }

    private TalentApplication on(TalentCandidate c, VacantPosition v) {
        return applications.findByCandidateIdAndVacancyId(c.getId(), v.getId()).orElseThrow(() -> ApiException.rule(c.getFullName() + " isn't on " + v.getCode() + "."));
    }

    /** Whoever is accepted on a position and not hired yet. */
    private TalentApplication accepted(Long vacancyId) {
        return applications.findByVacancyId(vacancyId).stream().filter(a -> a.getStatus() == Status.ACCEPTED)
                .filter(a -> candidates.findById(a.getCandidateId()).filter(c -> c.getHiredEmployee() == null && c.getDiscardedAt() == null).isPresent()).findFirst().orElse(null);
    }

    /** The open position a candidate is accepted for (one that was filled by someone else or cancelled no longer counts). */
    private TalentApplication acceptedOn(Long candidateId) {
        Set<Long> live = allLive();
        return applications.findByCandidateId(candidateId).stream().filter(a -> a.getStatus() == Status.ACCEPTED && live.contains(a.getVacancyId())).findFirst().orElse(null);
    }

    private boolean stillIn(Long candidateId) {
        Set<Long> live = allLive();
        return applications.findByCandidateId(candidateId).stream().anyMatch(a -> a.getStatus() == Status.IN && live.contains(a.getVacancyId()));
    }

    /** The job title without its level: what the pipeline is grouped by. */
    static String family(String title) {
        if (title == null) return null;
        String t = title.split("\\|")[0].replaceAll("(?i)\\b(junior|senior|mid|lead)\\b", "").replaceAll("\\s+", " ").trim();
        return t.isEmpty() ? null : t;
    }

    private static String blank(String s) { return s == null || s.isBlank() ? null : s.trim(); }
}
