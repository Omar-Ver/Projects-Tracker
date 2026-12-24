package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.web.dto.EmployeeDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDate;
import java.util.*;
import java.util.stream.Collectors;

/** Modules A, B and C: onboarding, directory/profile, resignation + backfill workflow. */
@Service
public class EmployeeService {

    @org.springframework.beans.factory.annotation.Autowired private com.poms.security.ClientVisibility visibility;
    private static final String ELSEWHERE = "someone at a client you don't have access to";

    private final EmployeeRepository employees;
    private final LwdReminderRepository lwdReminders;
    private final com.poms.repository.HireDateReminderRepository hireDateReminders;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final PurchaseOrderService poService;
    private final ClockService clock;
    private final InvoiceRepository invoices;
    private final SettingsService settings;
    private final AuditService audit;
    @org.springframework.beans.factory.annotation.Autowired
    private com.poms.repository.TalentApplicationRepository talent;
    @org.springframework.beans.factory.annotation.Autowired
    private WaitingForPoService waitingForPo;   // the temporary unit price of someone without a PO
    private final ProjectRepository projects;
    private final EmployeeRewardRepository rewards;
    private final SalaryChangeRepository salaryChanges;
    private final com.poms.repository.CostSplitRepository costSplits;
    private final org.springframework.beans.factory.ObjectProvider<InvoiceService> invoiceService;   // the line budget check (lazy: no cycle)

    public EmployeeService(EmployeeRepository employees, PoAssignmentRepository assignments,
                           VacantPositionRepository vacancies, PurchaseOrderService poService,
                           ClockService clock, InvoiceRepository invoices, SettingsService settings, AuditService audit,
                           ProjectRepository projects, EmployeeRewardRepository rewards,
                           SalaryChangeRepository salaryChanges, LwdReminderRepository lwdReminders,
                           com.poms.repository.HireDateReminderRepository hireDateReminders,
                           com.poms.repository.CostSplitRepository costSplits,
                           org.springframework.beans.factory.ObjectProvider<InvoiceService> invoiceService) {
        this.costSplits = costSplits; this.invoiceService = invoiceService;
        this.lwdReminders = lwdReminders; this.hireDateReminders = hireDateReminders;
        this.projects = projects; this.rewards = rewards; this.salaryChanges = salaryChanges;
        this.employees = employees; this.assignments = assignments; this.vacancies = vacancies;
        this.poService = poService; this.clock = clock;
        this.invoices = invoices; this.settings = settings; this.audit = audit;
    }

    // ================================================================== queries

    @Transactional(readOnly = true)
    public List<EmployeeSummary> list(String q, String status) { return list(q, status, null); }

    /** field: search only one column (hrCode, name, email, phone, role, po, project, team); empty = all of them. */
    @Transactional(readOnly = true)
    public List<EmployeeSummary> list(String q, String status, String field) {
        if (field != null && !field.isBlank() && !SEARCH_FIELDS.contains(field))
            throw new ApiException(org.springframework.http.HttpStatus.BAD_REQUEST, "Unknown search field: " + field, null);
        Map<Long, PoAssignment> current = assignments.findAllWithDetails().stream()
                .filter(PoAssignment::isActive)
                .collect(Collectors.toMap(a -> a.getEmployee().getId(), a -> a, (a, b) -> a));
        // For resigned employees show the last PO they were on.
        Map<Long, PoAssignment> last = assignments.findAllWithDetails().stream()
                .collect(Collectors.toMap(a -> a.getEmployee().getId(), a -> a,
                        (a, b) -> a.getStartDate().isAfter(b.getStartDate()) ? a : b));
        // Several terms at once: separated by commas, semicolons, new lines, tabs or "|" (e.g. a pasted column of
        // HR codes or PO numbers). A person matches if any term matches.
        List<String> needles = searchTerms(q);
        // hired into a position before its PO arrived: shown under that position's project
        Map<Long, String> projectWithoutPo = new HashMap<>();
        for (VacantPosition v : vacancies.findAllWithDetails())
            if (v.getStatus() == VacancyStatus.FILLED && !v.hasPo() && v.getFilledBy() != null && v.effectiveProject() != null)
                projectWithoutPo.putIfAbsent(v.getFilledBy().getId(), v.effectiveProject().getName());
        LocalDate today = clock.today();
        return employees.findAll().stream()
                // one status or several, comma-separated (any of them)
                .filter(e -> status == null || status.isBlank() || Arrays.stream(status.split(",")).map(String::trim).filter(s -> !s.isEmpty())
                        .anyMatch(s -> "DROPPED".equalsIgnoreCase(s) ? e.isDropped() : !e.isDropped() && e.displayStatus(today).equalsIgnoreCase(s)))
                .map(e -> DtoMapper.summary(e, current.getOrDefault(e.getId(), last.get(e.getId())), today, projectWithoutPo.get(e.getId())))
                .filter(s -> needles.isEmpty() || needles.stream().anyMatch(n -> matches(s, n, field)))
                .sorted(Comparator.comparing(EmployeeSummary::employeeId))
                .toList();
    }

    /** One thing that happened to a person in a month. kind: JOINED, WAITING, RESIGNED, LEFT, DROPPED. */
    public record MonthEvent(String kind, LocalDate date) {}
    public record MonthEvents(Long id, List<MonthEvent> events) {}

    /**
     * Who joined (hiring date in the month), was still waiting to join at its end (on the books by then, starting
     * later), resigned (resignation recorded in the month), left (last working day in the month) or dropped the offer
     * in it. Someone who dropped the offer is never counted as joining or waiting from that day on.
     */
    @Transactional(readOnly = true)
    public List<MonthEvents> monthEvents(java.time.YearMonth month) {
        LocalDate start = month.atDay(1), end = month.atEndOfMonth();
        java.time.ZoneId zone = java.time.ZoneId.systemDefault();
        List<MonthEvents> out = new ArrayList<>();
        for (Employee e : employees.findAll()) {
            List<MonthEvent> ev = new ArrayList<>();
            boolean dropped = e.isDropped();
            LocalDate droppedOn = dropped ? e.getResignedOn() : null;
            boolean droppedByEnd = dropped && (droppedOn == null || !droppedOn.isAfter(end));
            LocalDate added = e.getCreatedAt() == null ? null : e.getCreatedAt().atZone(zone).toLocalDate();
            LocalDate hire = e.isHireDatePending() ? null : e.getHireDate();
            if (!dropped && hire != null && !hire.isBefore(start) && !hire.isAfter(end)) ev.add(new MonthEvent("JOINED", hire));
            if (!droppedByEnd && (added == null || !added.isAfter(end)) && (hire == null ? e.isHireDatePending() : hire.isAfter(end)))
                ev.add(new MonthEvent("WAITING", hire));
            if (!dropped && e.getResignationRecordedOn() != null && !e.getResignationRecordedOn().isBefore(start) && !e.getResignationRecordedOn().isAfter(end))
                ev.add(new MonthEvent("RESIGNED", e.getResignationRecordedOn()));
            if (!dropped && e.getLastWorkingDay() != null && !e.getLastWorkingDay().isBefore(start) && !e.getLastWorkingDay().isAfter(end))
                ev.add(new MonthEvent("LEFT", e.getLastWorkingDay()));
            if (dropped && droppedOn != null && !droppedOn.isBefore(start) && !droppedOn.isAfter(end)) ev.add(new MonthEvent("DROPPED", droppedOn));
            if (!ev.isEmpty()) out.add(new MonthEvents(e.getId(), ev));
        }
        return out;
    }

    /** The search box's terms: split on , ; | tab and new lines (not spaces, so "Sarah Mitchell" stays one term). */
    public static List<String> searchTerms(String q) {
        if (q == null || q.isBlank()) return List.of();
        return Arrays.stream(q.split("[,;|\\t\\r\\n]+")).map(s -> s.trim().toLowerCase(Locale.ROOT)).filter(s -> !s.isEmpty()).distinct().toList();
    }

    public static final Set<String> SEARCH_FIELDS = Set.of("hrCode", "name", "email", "phone", "role", "po", "project", "team");

    private static boolean matches(EmployeeSummary s, String needle, String field) {
        if (field != null && !field.isBlank()) return switch (field) {
            case "hrCode" -> contains(s.employeeId(), needle);
            case "name" -> contains(s.fullName(), needle) || contains(s.shortName(), needle);
            case "email" -> contains(s.email(), needle) || contains(s.workEmail(), needle);
            case "phone" -> Phones.finds(s.phone(), needle);
            case "role" -> contains(s.role(), needle);
            case "po" -> contains(s.currentPoNumber(), needle);
            case "project" -> contains(s.projectName(), needle);
            case "team" -> contains(s.team(), needle);
            default -> false;
        };
        return contains(s.employeeId(), needle) || contains(s.fullName(), needle)
                || contains(s.email(), needle) || contains(s.workEmail(), needle) || contains(s.role(), needle) || contains(s.currentPoNumber(), needle)
                || contains(s.projectName(), needle)
                || contains(s.shortName(), needle) || contains(s.team(), needle)
                // phone is optional (imported records may have none)
                || Phones.finds(s.phone(), needle);
    }

    /** Bulk edit of one person: only the fields given change (an empty text clears it). Resigned: administrators only. */
    @Transactional
    public String bulkEdit(Long id, BulkEditRequest req) {
        Employee e = find(id);
        if (e.getStatus() == EmployeeStatus.RESIGNED && !com.poms.security.Access.can(Permission.ADMIN))
            throw ApiException.rule("Resigned: only an administrator can change this profile.");
        // bulk edit changes HR details (and the team): each still needs its own permission
        Map<String, String> refused = new LinkedHashMap<>();
        if (req.team() != null && !Objects.equals(e.getTeam(), blankToNull(req.team()))) need(refused, Permission.TEAMS, "team", "the team", true);
        need(refused, Permission.EDIT_HR, "recruiter", "the recruiter", req.recruiter() != null && !sameText(e.getRecruiter(), req.recruiter()));
        need(refused, Permission.EDIT_HR, "noticePeriod", "the notice period", req.noticePeriod() != null && !sameText(e.getNoticePeriod(), req.noticePeriod()));
        need(refused, Permission.EDIT_HR, "contractEndDate", "the contract end date", req.contractEndDate() != null && !req.contractEndDate().equals(e.getContractEndDate()));
        if (!refused.isEmpty())
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You may not change some of these fields.", refused);
        List<String> changes = new ArrayList<>();
        if (req.team() != null && com.poms.security.Access.can(Permission.TEAMS) && !Objects.equals(e.getTeam(), blankToNull(req.team()))) { e.setTeam(blankToNull(req.team())); changes.add("team → " + (e.getTeam() == null ? "none" : e.getTeam())); }
        if (req.recruiter() != null && !Objects.equals(e.getRecruiter(), blankToNull(req.recruiter()))) { e.setRecruiter(blankToNull(req.recruiter())); changes.add("recruiter → " + (e.getRecruiter() == null ? "none" : e.getRecruiter())); }
        if (req.noticePeriod() != null && !Objects.equals(e.getNoticePeriod(), blankToNull(req.noticePeriod()))) { e.setNoticePeriod(blankToNull(req.noticePeriod())); changes.add("notice period → " + (e.getNoticePeriod() == null ? "none" : e.getNoticePeriod())); }
        if (req.contractEndDate() != null && !req.contractEndDate().equals(e.getContractEndDate())) {
            if (req.contractEndDate().isBefore(e.getHireDate())) throw ApiException.rule("The contract end is before the hire date (" + e.getHireDate() + ").");
            e.setContractEndDate(req.contractEndDate()); changes.add("contract end → " + req.contractEndDate());
        }
        if (changes.isEmpty()) return "No change.";
        audit.record("EMPLOYEE_UPDATED", "Employee", id, e.getEmployeeId(), e.getFullName() + " (bulk edit): " + String.join("; ", changes));
        return String.join("; ", changes);
    }

    /** Sets the resignation reason when a bulk last working day gives one. */
    @Transactional
    public void setResignationReason(Long id, String reason) {
        Employee e = find(id);
        if (!Normalizer.isBlank(reason)) e.setResignationReason(reason.trim());
    }

    @Transactional(readOnly = true)
    public EmployeeDetail get(Long id) {
        return detail(find(id));
    }

    @Transactional(readOnly = true)
    public NextIdResponse nextEmployeeId() {
        String prefix = settings.employeeIdPrefix();
        int max = employees.findEmployeeIdsWithPrefix(prefix).stream()
                .map(s -> s.substring(prefix.length()))
                .filter(s -> s.matches("\\d+"))
                .mapToInt(Integer::parseInt).max().orElse(1000);
        return new NextIdResponse(prefix + String.format("%04d", Math.max(max + 1, 1001)));
    }

    /**
     * Real-time duplicate check used while typing and right after resume parsing.
     * Uniqueness spans every status - a RESIGNED employee's phone/email/ID can never be re-used.
     */
    @Transactional(readOnly = true)
    public UniquenessResult checkUnique(String employeeId, String email, String phone, Long excludeId) {
        Map<String, String> conflicts = new LinkedHashMap<>();
        Map<Employee, List<String>> blacklisted = new LinkedHashMap<>();
        String nEmail = Normalizer.email(email);
        String nPhone = Normalizer.phone(phone);
        if (!Normalizer.isBlank(employeeId)) {
            employees.findByEmployeeIdIgnoreCase(Normalizer.employeeId(employeeId))
                    .filter(e -> !e.getId().equals(excludeId))
                    .ifPresent(e -> conflicts.put("employeeId", "Employee ID " + e.getEmployeeId() + " is already assigned to " + (visibility.seesEmployee(e.getId()) ? who(e) : ELSEWHERE) + "."));
        }
        if (!Normalizer.isBlank(nEmail)) {
            employees.findByEmailNormalized(nEmail).filter(e -> !e.getId().equals(excludeId))
                    .ifPresent(e -> { conflicts.put("email", "Email already registered to " + (visibility.seesEmployee(e.getId()) ? e.getEmployeeId() + " - " + who(e) : ELSEWHERE) + "."); if (e.isBlacklisted() && visibility.seesEmployee(e.getId())) blacklisted.computeIfAbsent(e, k -> new ArrayList<>()).add("email"); });
        }
        if (!Normalizer.isBlank(nPhone) && nPhone.replace("+", "").length() >= 7) {
            employees.findByPhoneNormalized(nPhone).filter(e -> !e.getId().equals(excludeId))
                    .ifPresent(e -> { conflicts.put("phone", "Phone number already registered to " + (visibility.seesEmployee(e.getId()) ? e.getEmployeeId() + " - " + who(e) : ELSEWHERE) + "."); if (e.isBlacklisted() && visibility.seesEmployee(e.getId())) blacklisted.computeIfAbsent(e, k -> new ArrayList<>()).add("phone"); });
        }
        BlacklistMatch match = blacklisted.entrySet().stream().findFirst().map(x -> {
            Employee b = x.getKey();
            return new BlacklistMatch(b.getId(), b.getEmployeeId(), b.getFullName(), b.statusLabel(clock.today()),
                    BlacklistService.seesReason() ? b.getBlacklistReason() : null, x.getValue(), b.getStatus() == EmployeeStatus.RESIGNED);
        }).orElse(null);
        return new UniquenessResult(conflicts.isEmpty(), conflicts, nEmail, nPhone, match);
    }

    // ================================================================== onboarding (Module A)

    @Transactional
    public EmployeeDetail create(CreateEmployeeRequest req) {
        // The hiring date may not be known yet when the position is filled: a placeholder (today) is stored and
        // flagged; they hold the position but go on the PO line only once the real date is set (HireDateService).
        boolean pending = Boolean.TRUE.equals(req.hireDatePending());
        if (req.hireDate() == null && !pending)
            throw ApiException.rule("Hire date is required.", Map.of("hireDate", "Enter the hire date, or tick \"Not known yet\"."));
        if (pending) {
            if (req.poStartDate() != null || (req.extra() != null && (req.extra().resignedOn() != null
                    || (req.extra().contractEndDate() != null && req.extra().contractEndDate().isBefore(clock.today())))))
                throw ApiException.rule("Set the hiring date first.", Map.of("hireDate",
                        "A PO start date, a resignation or a past contract end needs the hiring date: enter it, or leave those empty."));
            if (req.hireDate() == null) req = withHireDate(req, clock.today());
        }
        String code = Normalizer.isBlank(req.employeeId())
                ? (req.autoGenerateId() ? nextEmployeeId().employeeId() : null)
                : Normalizer.employeeId(req.employeeId());
        if (code == null)
            throw ApiException.rule("Employee ID is required.", Map.of("employeeId", "Enter an Employee ID or choose auto-generate."));
        if (!code.matches("^[A-Z0-9][A-Z0-9_-]{1,29}$"))
            throw ApiException.rule("Invalid Employee ID.", Map.of("employeeId", "Use letters, digits, '-' or '_' (e.g. EMP-1042)."));

        UniquenessResult u = checkUnique(code, req.email(), req.phone(), null);
        if (!u.available() && u.blacklisted() != null && u.blacklisted().canRequest()) {
            // a blacklisted person who has left: the screen offers to send their re-hire for approval
            Map<String, String> errs = new LinkedHashMap<>(u.conflicts());
            errs.put("blacklisted", u.blacklisted().fullName() + " (" + u.blacklisted().employeeId() + ") is blacklisted: they can't be added without approval.");
            throw ApiException.conflict("Blacklisted candidate.", errs);
        }
        if (!u.available()) throw ApiException.conflict("Duplicate employee data detected.", u.conflicts());

        // Someone entered with a resignation date that has already passed is history: they take no slot now, so the
        // free-slot, "replacing someone?" and closed-PO checks do not apply to them.
        // A contract end date that has already passed (and no resignation date) means the same: they worked from the
        // hire date to the contract end and left, so they are added as Resigned with that period in their history.
        LocalDate contractEnded = req.extra() != null && req.extra().resignedOn() == null && req.extra().contractEndDate() != null
                && req.extra().contractEndDate().isBefore(clock.today()) ? req.extra().contractEndDate() : null;
        if (req.extra() != null && req.extra().contractEndDate() != null && req.extra().contractEndDate().isBefore(req.hireDate()))
            throw ApiException.rule("Contract end before hire date.", Map.of("contractEndDate",
                    "The contract end can't be before the hire date (" + req.hireDate() + ")."));
        boolean pastLeaver = (req.extra() != null && req.extra().resignedOn() != null && !req.extra().resignedOn().isAfter(clock.today()))
                || contractEnded != null;
        // Filling a vacancy (directly, or as a leaver's replacement) and adding someone on a free slot are separate permissions.
        boolean filling = req.vacancyId() != null || req.replacesEmployeeId() != null;
        if (filling && !com.poms.security.Access.can(Permission.EMPLOYEES_FILL))
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You may not fill vacant positions.",
                    Map.of("allocation", "Your role can't fill vacant positions or hire replacements. Ask an administrator for \"Fill vacant positions\"."));
        if (!filling && !com.poms.security.Access.can(Permission.EMPLOYEES_ADD))
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You may not add new candidates.",
                    Map.of("allocation", "Your role can only fill open vacant positions. Ask an administrator for \"Add new candidates\"."));
        // Mandatory PO allocation: a free line item slot or an open vacancy.
        PoLineItem lineItem;
        VacantPosition vacancy = null;
        java.math.BigDecimal rate;
        // A free-slot hire on a line where people already work (or a vacancy is open): ask whether it replaces
        // someone, so one position is never staffed twice. A replacement goes through the leaver's vacancy.
        if (req.vacancyId() == null && req.lineItemId() != null) {
            PoLineItem li = poService.findLineItem(req.lineItemId());
            if (req.replacesEmployeeId() != null)
                vacancy = replacementVacancy(li, req.replacesEmployeeId(), req.replacedLastWorkingDay());
            else if (!pastLeaver && !Boolean.TRUE.equals(req.additionalHeadcount())) {
                String held = lineHolders(li);
                if (held != null)
                    throw ApiException.conflict("Is this hire replacing someone on this line?", Map.of("lineOccupied",
                            "PO " + li.getPurchaseOrder().getPoNumber() + " line " + li.getLineNumber() + " already has " + held
                                    + ". Say whether the new hire replaces one of them or is an additional person on the line."));
            }
        }
        // replacing someone who isn't on this line (or has already left): linked after saving the new hire
        Long linkLeaver = vacancy == null && req.vacancyId() == null && req.replacesEmployeeId() != null ? req.replacesEmployeeId() : null;
        if (vacancy != null) {
            lineItem = vacancy.getLineItem();
            rate = vacancy.getMonthlyRate();
        } else if (req.vacancyId() != null) {
            vacancy = vacancies.findById(req.vacancyId()).orElseThrow(() -> ApiException.rule("Vacancy not found.",
                    Map.of("allocation", "Selected vacant position does not exist.")));
            if (vacancy.getStatus() == VacancyStatus.ON_HOLD)
                throw ApiException.rule("This position is on hold.", Map.of("allocation", "Vacancy " + vacancy.getCode() + " is on hold: resume it first (Vacancies page)."));
            if (vacancy.getStatus() != VacancyStatus.OPEN)
                throw ApiException.rule("Vacancy is no longer open.", Map.of("allocation", "This vacant position has already been " + vacancy.getStatus().name().toLowerCase() + "."));
            if (!vacancy.hasPo()) {
                // onboarding before the PO arrives is its own permission (administrators by default)
                if (!com.poms.security.Access.can(Permission.HIRE_WITHOUT_PO))
                    throw ApiException.rule("This position has no PO yet.", Map.of("allocation", "Assign a PO line to vacancy " + vacancy.getCode()
                            + " first (Projects or Purchase orders). Onboarding before the PO arrives needs the \"Onboard without a PO\" permission."));
                if (pastLeaver)
                    throw ApiException.rule("Already left.", Map.of("allocation", "Someone who has already left can't be onboarded into a position without a PO."));
                requireLevel(req, vacancy);
                return onboardWithoutPo(req, code, vacancy);
            }
            lineItem = vacancy.getLineItem();
            rate = vacancy.getMonthlyRate();
        } else if (req.lineItemId() != null) {
            lineItem = poService.findLineItem(req.lineItemId());
            if (!pastLeaver && PurchaseOrderService.available(lineItem, poService.slotUsage()) <= 0)
                throw ApiException.rule("No free slot on this line item.", Map.of("allocation",
                        "PO " + lineItem.getPurchaseOrder().getPoNumber() + " line " + lineItem.getLineNumber()
                                + " is fully allocated. Pick another line item or an open vacant position."));
            rate = lineItem.getMonthlyRate();
        } else {
            throw ApiException.rule("PO allocation is required.", Map.of("allocation",
                    "Every hire must be linked to a PO Number and Line Item (or an open vacant position)."));
        }
        if (vacancy != null && !pastLeaver) requireLevel(req, vacancy);
        // a special unit price for this person instead of the line's (or the vacancy's)
        if (req.unitPrice() != null && req.unitPrice().compareTo(rate) != 0) {
            if (!com.poms.security.Access.can(Permission.PO_PRICES))
                throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "Setting a special unit price needs the \"Unit prices & billing dates\" permission.", null);
            rate = req.unitPrice();
        }
        PurchaseOrder po = lineItem.getPurchaseOrder();
        if (po.getStatus() != PoStatus.ACTIVE && !pastLeaver)
            throw ApiException.rule("PO is closed.", Map.of("allocation", "PO " + po.getPoNumber() + " is closed."));
        // PO start date: when billing on this PO starts (defaults to the hire date; may be later, never earlier).
        LocalDate poStart = req.poStartDate() != null ? req.poStartDate() : req.hireDate();
        if (poStart.isBefore(req.hireDate()))
            throw ApiException.rule("PO start date before hire date.", Map.of("poStartDate",
                    "The PO start date can't be before the hire date (" + req.hireDate() + ")."));
        // starting after the PO ends: the hiring date stands on its own and the position waits for a PO (like hiring
        // before the PO arrives). Not for someone entered with an exit already, nor with a separate PO start date.
        boolean afterPoEnd = poStart.isAfter(po.getEndDate()) && !pending && req.poStartDate() == null && !pastLeaver
                && (req.extra() == null || req.extra().resignedOn() == null);
        if (poStart.isAfter(po.getEndDate()) && !afterPoEnd)
            throw ApiException.rule("PO start date outside PO period.", Map.of(req.poStartDate() != null ? "poStartDate" : "hireDate",
                    "Starts after PO " + po.getPoNumber() + " ends (" + po.getEndDate() + ")."));
        // the time on the line can't run past the contract (or the resignation date)
        LocalDate contractEnd = req.extra() == null ? null : req.extra().resignedOn() != null ? req.extra().resignedOn() : req.extra().contractEndDate();
        if (contractEnd != null && poStart.isAfter(contractEnd))
            throw ApiException.rule("Starts after the contract ends.", Map.of(req.poStartDate() != null ? "poStartDate" : "hireDate",
                    "The time on the PO line can't start after " + (req.extra().resignedOn() != null ? "the resignation date" : "the contract end")
                            + " (" + contractEnd + ")."));

        Employee e = new Employee(code);
        e.setSystemEmployeeId(req.autoGenerateId());   // auto-generated: real HR code needed later
        apply(e, req.fullName(), req.email(), req.phone(), req.role(), req.hireDate(), req.monthlySalary(),
                req.skills(), req.experienceYears());
        applyExtra(e, req.extra());
        if (!Normalizer.isBlank(req.linkedin())) e.setLinkedin(LinkedIn.required(req.linkedin()));
        if (!com.poms.security.Access.seesBudget()) e.setPositionBudget(null);   // not theirs to set: the line / vacancy default applies
        if (!com.poms.security.Access.seesSalary()) e.setMonthlySalary(null);
        if (vacancy != null && e.getSeniority() == null) e.setSeniority(vacancy.level());   // comes in at the position's level
        if (e.getPositionBudget() == null && vacancy != null) e.setPositionBudget(vacancy.getPositionBudget());
        if (vacancy != null && vacancy.getTeam() != null && e.getTeam() == null) e.setTeam(vacancy.getTeam());   // joins the position's team
        if (e.getPositionBudget() == null) e.setPositionBudget(lineItem.getPositionBudget());   // default from the line
        if (e.getContractEndDate() == null && !pending) e.setContractEndDate(defaultContractEnd(e.getHireDate(), clock.today()));   // yearly contract
        e.setStatus(EmployeeStatus.HIRED);
        e.setHireDatePending(pending);
        employees.saveAndFlush(e);

        if (afterPoEnd) {
            if (vacancy == null) {
                vacancy = new VacantPosition(lineItem, rate, e.getRole(), null, clock.today());
                vacancy.setTeam(e.getTeam());
                vacancy.setPositionBudget(e.getPositionBudget());
            }
            if (vacancy.getProject() == null) vacancy.setProject(vacancy.effectiveProject());
            vacancy.setMonthlyRate(rate);
            vacancy.setLineItem(null);
            vacancies.save(vacancy);
            vacancy.fill(e, req.hireDate());
            if (linkLeaver != null) linkReplacement(e, find(linkLeaver), req.replacedLastWorkingDay(), poStart);
            audit.record("EMPLOYEE_ONBOARDED", "Employee", e.getId(), code, e.getFullName() + " from " + req.hireDate() + ": joins after PO "
                    + po.getPoNumber() + " ends (" + po.getEndDate() + "), so the position (" + vacancy.getCode() + ") waits for a PO");
            audit.record("EMPLOYEE_NEEDS_PO", "Employee", e.getId(), code,
                    "Hiring date " + req.hireDate() + " is after PO " + po.getPoNumber() + " ends: needs a PO line (position " + vacancy.getCode() + ")");
            recordOnVacancy(vacancy, "VACANCY_FILLED_WITHOUT_PO", "Filled by " + code + " " + e.getFullName() + " from " + req.hireDate()
                    + ", after PO " + po.getPoNumber() + " ends; assign a PO line to the position to bill them");
            return detail(e);
        }
        if (pending) {
            // holds the position (a filled vacancy on the line keeps the slot taken) but isn't on the line: nothing is
            // billed until the hiring date is set, which puts them on it from that day
            if (vacancy == null) {
                vacancy = new VacantPosition(lineItem, rate, e.getRole(), null, clock.today());
                vacancy.setProject(po.getProject());
                vacancy.setTeam(e.getTeam());
                vacancy.setPositionBudget(e.getPositionBudget());
                vacancies.save(vacancy);
            }
            vacancy.setMonthlyRate(rate);
            vacancy.fill(e, null);
            if (linkLeaver != null) linkReplacement(e, find(linkLeaver), req.replacedLastWorkingDay(), poStart);
            audit.record("EMPLOYEE_ONBOARDED", "Employee", e.getId(), code, e.getFullName() + " → " + po.getPoNumber() + " / line "
                    + lineItem.getLineNumber() + ", hiring date not known yet (fills vacancy " + vacancy.getCode() + "); goes on the line once it is set");
            recordOnVacancy(vacancy, "VACANCY_FILLED", "Filled by " + code + " " + e.getFullName() + "; hiring date to be set");
            return detail(e);
        }

        PoAssignment first = new PoAssignment(e, lineItem, poStart, rate);
        if (vacancy != null) first.setProject(vacancy.getProject());
        assignments.save(first);
        if (vacancy != null) vacancy.fill(e, poStart);
        if (linkLeaver != null) linkReplacement(e, find(linkLeaver), req.replacedLastWorkingDay(), poStart);
        audit.record("EMPLOYEE_ONBOARDED", "Employee", e.getId(), code, e.getFullName() + " → " + po.getPoNumber() + " / line "
                + lineItem.getLineNumber() + " from " + poStart + (vacancy != null ? " (fills vacancy " + vacancy.getCode() + ")" : ""));
        audit.record("EMPLOYEE_ASSIGNED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + lineItem.getLineNumber(),
                code + " " + e.getFullName() + " billed from " + poStart + (vacancy != null ? ", fills vacancy " + vacancy.getCode() : ""));
        // entered with a resignation date (e.g. someone who already left): record it as their last working day
        if (e.getResignedOn() != null) {
            assignments.flush();
            applyResignationDate(e, e.getResignedOn());
        } else if (contractEnded != null) {
            // contract already over: it ended on their last working day (Resigned; the line period ends on it)
            assignments.flush();
            if (e.getResignationReason() == null) e.setResignationReason("Contract ended");
            e.setExitType(Employee.CONTRACT_END);
            applyResignationDate(e, contractEnded);
        }
        return detail(e);
    }

    /** A position is filled at a known level: the one given, else the position's own. */
    private static void requireLevel(CreateEmployeeRequest req, VacantPosition v) {
        if ((req.extra() == null || Normalizer.isBlank(req.extra().seniority())) && v.level() == null)
            throw ApiException.rule("Seniority is required.", Map.of("seniority", "Choose the seniority: " + v.getCode() + " has none set, and it is needed to fill a position."));
    }

    /**
     * Onboards someone into a vacant position that has no PO yet: they are hired and the position is filled, but
     * nothing is billed until a PO line is assigned to the position (then they go on that line, from their start).
     */
    private EmployeeDetail onboardWithoutPo(CreateEmployeeRequest req, String code, VacantPosition vacancy) {
        Employee e = new Employee(code);
        e.setSystemEmployeeId(req.autoGenerateId());
        apply(e, req.fullName(), req.email(), req.phone(), req.role(), req.hireDate(), req.monthlySalary(), req.skills(), req.experienceYears());
        applyExtra(e, req.extra());
        if (!Normalizer.isBlank(req.linkedin())) e.setLinkedin(LinkedIn.required(req.linkedin()));
        if (e.getSeniority() == null) e.setSeniority(vacancy.level());
        if (!com.poms.security.Access.seesBudget()) e.setPositionBudget(null);
        if (!com.poms.security.Access.seesSalary()) e.setMonthlySalary(null);
        if (e.getPositionBudget() == null) e.setPositionBudget(vacancy.getPositionBudget());
        if (vacancy.getTeam() != null && e.getTeam() == null) e.setTeam(vacancy.getTeam());
        boolean pending = Boolean.TRUE.equals(req.hireDatePending());
        if (e.getContractEndDate() == null && !pending) e.setContractEndDate(defaultContractEnd(e.getHireDate(), clock.today()));
        e.setHireDatePending(pending);
        e.setStatus(EmployeeStatus.HIRED);
        employees.saveAndFlush(e);
        vacancy.fill(e, pending ? null : req.hireDate());
        String project = vacancy.effectiveProject() == null ? "no project" : vacancy.effectiveProject().getName();
        audit.record("EMPLOYEE_ONBOARDED", "Employee", e.getId(), code, e.getFullName() + " → " + project
                + " without a PO (fills vacancy " + vacancy.getCode() + "); goes on the PO line when one is assigned to the position");
        recordOnVacancy(vacancy, "VACANCY_FILLED_WITHOUT_PO", "Filled by " + code + " " + e.getFullName() + " from " + req.hireDate()
                + " before the PO arrived; assign the PO line to the position to bill them");
        return detail(e);
    }

    /**
     * A resignation date typed into the add / edit form becomes the last working day (no replacement is opened;
     * use the Resignation panel for that). For someone already resigned (administrators), the date is corrected.
     */
    private void applyResignationDate(Employee e, LocalDate date) {
        if (date.isBefore(e.getHireDate()))
            throw ApiException.rule("Resignation date before hire date.", Map.of("resignedOn", "The resignation date can't be before the hire date (" + e.getHireDate() + ")."));
        if (e.getStatus() != EmployeeStatus.RESIGNED) {
            setLastWorkingDay(e.getId(), new LastWorkingDayRequest(date, e.getReplacementRequested() == null ? false : null));
            return;
        }
        if (date.isAfter(clock.today()))
            throw ApiException.rule("Date in the future.", Map.of("resignedOn", e.getEmployeeId()
                    + " has already resigned: the corrected date must be today or earlier."));
        LocalDate old = e.getLastWorkingDay();
        assignments.findByEmployeeIdOrderByStartDateDesc(e.getId()).stream()
                .filter(a -> !a.isActive() && "RESIGNED".equals(a.getEndReason()) && Objects.equals(a.getEndDate(), old)).findFirst()
                .ifPresent(a -> a.setEndDate(date.isBefore(a.getStartDate()) ? a.getStartDate() : date));
        e.setLastWorkingDay(date);
        e.setContractEndDate(date);
        audit.record("LWD_SET", "Employee", e.getId(), e.getEmployeeId(), "Last working day corrected " + old + " → " + date + "; contract end " + date);
    }

    // ================================================================== past PO work (history added later)

    public static final String ADDED_LATER = "ADDED_LATER";

    /**
     * Records PO work that wasn't entered at the time: a closed assignment on a PO line for a past period.
     * It counts like any other history (reports, re-generated invoices for those months).
     */
    @Transactional
    public EmployeeDetail addPastAssignment(Long id, PastAssignmentRequest req) {
        Employee e = find(id);
        PoLineItem li = poService.findLineItem(req.lineItemId());
        PurchaseOrder po = li.getPurchaseOrder();
        LocalDate from = req.startDate(), to = req.endDate();
        String where = po.getPoNumber() + " line " + li.getLineNumber();
        if (to.isBefore(from)) throw ApiException.rule("The period ends before it starts.", Map.of("endDate", "Pick an end date on or after the start."));
        if (!to.isBefore(clock.today()))
            throw ApiException.rule("Not a past period.", Map.of("endDate", "This is for work that has ended (before today). For current work use Assign / Re-allocate PO."));
        // the month before the PO starts counts too (someone who joined just before the PO was issued)
        // before the PO: only its lead-in month. After the PO ended is allowed: billed while the line has budget (checked once saved)
        if (from.isBefore(ProRata.earliestBillable(po.getStartDate())))
            throw ApiException.rule("Before the PO starts.", Map.of("startDate", where + " runs " + po.getStartDate() + " to " + po.getEndDate()
                    + " (work from " + ProRata.earliestBillable(po.getStartDate()) + ", the month before it starts, can be billed on it too)."));
        if (e.getLastWorkingDay() != null && from.isAfter(e.getLastWorkingDay()))
            throw ApiException.rule("After the last working day.", Map.of("startDate", e.getEmployeeId() + "'s last working day is " + e.getLastWorkingDay() + "."));
        String endLimit = periodEndProblem(e, to);
        if (endLimit != null) throw ApiException.rule("Past the contract.", Map.of("endDate", endLimit));
        // one PO line at a time (billing part of the price on other lines is a cost split, not a second line)
        refuseOverlap(e, null, from, to);
        java.math.BigDecimal rate = req.monthlyRate() != null ? req.monthlyRate() : li.getMonthlyRate();
        PoAssignment a = new PoAssignment(e, li, from, rate);
        if (req.projectId() != null && !req.projectId().equals(po.getProject().getId()))
            a.setProject(projects.findById(req.projectId()).orElseThrow(() -> ApiException.rule("Project not found.", Map.of("projectId", "Project not found."))));
        ClientService.requireSameClient(a.getProject(), po, "projectId");
        a.close(to, ADDED_LATER);
        a.setBillPastPoEnd(to.isAfter(po.getEndDate()));
        assignments.save(a);
        invoiceService.getObject().checkPastPoEndBudget(a);
        String note = "";
        if (from.isBefore(e.getHireDate())) { note = "; hire date " + e.getHireDate() + " → " + from; e.setHireDate(from); }
        audit.record("PO_HISTORY_ADDED", "Employee", id, e.getEmployeeId(), where + " from " + from + " to " + to + " at " + rate + "/mo (added later)" + note + (a.isBillPastPoEnd() ? "; after the PO end (" + po.getEndDate() + ")" : ""));
        audit.record("EMPLOYEE_ASSIGNED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + li.getLineNumber(),
                e.getEmployeeId() + " " + e.getFullName() + " " + from + " to " + to + " (past work added later)");
        return detail(e);
    }

    /**
     * Time on a PO line can't run past the person's last working day or their contract end. Returns why, or null.
     * Shared by past work and by changing someone's period on a line.
     */
    public static String periodEndProblem(Employee e, LocalDate end) {
        if (end == null) return null;
        if (e.getLastWorkingDay() != null && end.isAfter(e.getLastWorkingDay()))
            return e.getFullName() + "'s last working day is " + e.getLastWorkingDay() + ": the period must end on or before it.";
        if (e.getContractEndDate() != null && end.isAfter(e.getContractEndDate()))
            return e.getFullName() + "'s contract ends on " + e.getContractEndDate() + ": the period must end on or before it.";
        return null;
    }

    /**
     * A person is on one PO line at a time: refuses a period that overlaps another of their PO lines (the current line
     * runs on with no end). Billing part of their price on other lines is done with a cost split instead.
     */
    private void refuseOverlap(Employee e, Long skipId, LocalDate from, LocalDate to) {
        for (PoAssignment b : com.poms.security.ClientVisibility.unrestricted(() -> assignments.findByEmployeeIdOrderByStartDateDesc(e.getId()))) {
            if (b.getId().equals(skipId)) continue;
            LocalDate bEnd = b.getEndDate() == null ? LocalDate.MAX : b.getEndDate();
            if (!from.isAfter(bEnd) && !to.isBefore(b.getStartDate())) {
                String where = !visibility.seesAssignment(b.getId()) ? "a PO of a client you don't have access to"
                        : b.getLineItem().getPurchaseOrder().getPoNumber() + " line " + b.getLineItem().getLineNumber();
                throw ApiException.rule("Overlaps another PO line.", Map.of("startDate", e.getFullName() + " is on " + where + " from " + b.getStartDate()
                        + (b.getEndDate() == null ? " (their current line)" : " to " + b.getEndDate())
                        + ". Someone can only be on one PO line at a time: change the dates so they don't overlap, or use Cost split to bill part of their price on another line."));
            }
        }
    }

    /** Issued invoices that bill this PO history entry's line for this person during its period. */
    private List<String> billedOn(Employee e, PoAssignment a) {
        String poNo = a.getLineItem().getPurchaseOrder().getPoNumber(), line = a.getLineItem().getLineNumber();
        LocalDate end = a.getEndDate() == null ? LocalDate.MAX : a.getEndDate();
        return com.poms.security.ClientVisibility.unrestricted(() -> invoices.findAll()).stream().filter(inv -> inv.getLines().stream().anyMatch(l -> l.getEmployeeCode().equals(e.getEmployeeId())
                && l.getPoNumber().equals(poNo) && l.getLineNumber().equals(line)
                && !l.getPeriodTo().isBefore(a.getStartDate()) && !l.getPeriodFrom().isAfter(end))).map(Invoice::getInvoiceNumber).toList();
    }

    private PoAssignment historyEntry(Long id, Long assignmentId) {
        return assignments.findById(assignmentId).filter(x -> x.getEmployee().getId().equals(id))
                .orElseThrow(() -> ApiException.notFound("PO history entry not found."));
    }

    /**
     * Fixes a PO history entry entered wrongly, whatever the person's status. An ended entry: its PO line, period and
     * rate. The current line: its start, or the right line when they were put on the wrong one by mistake (a real move is
     * Re-allocate PO, which keeps the old line in the history). Same checks as adding
     * past work (inside the PO, not past the last working day or contract, no overlap with their other lines), and
     * not once the entry is billed on an issued invoice.
     */
    @Transactional
    public EmployeeDetail updateHistoryEntry(Long id, Long assignmentId, HistoryEntryRequest req) {
        Employee e = find(id);
        PoAssignment a = historyEntry(id, assignmentId);
        if (a.isActive()) {
            if (req.vacancyId() != null || req.lineItemId() != null && !req.lineItemId().equals(a.getLineItem().getId())) {
                correctCurrentLine(e, a, req);
                return detail(e);
            }
            if (req.startDate() == null || req.startDate().equals(a.getStartDate()))
                throw ApiException.rule("Nothing changed.", Map.of("startDate", "Pick a different start date."));
            poService.changeAssignmentPeriod(a.getLineItem().getPurchaseOrder().getId(), a.getId(), req.startDate(), null);
            return detail(e);
        }
        PoLineItem li = req.lineItemId() == null ? a.getLineItem() : poService.findLineItem(req.lineItemId());
        PurchaseOrder po = li.getPurchaseOrder();
        boolean lineChanged = !li.getId().equals(a.getLineItem().getId());
        LocalDate from = req.startDate() != null ? req.startDate() : a.getStartDate();
        LocalDate to = req.endDate() != null ? req.endDate() : a.getEndDate();
        java.math.BigDecimal rate = req.monthlyRate() != null ? req.monthlyRate() : lineChanged ? li.getMonthlyRate() : a.getMonthlyRate();
        if (!lineChanged && from.equals(a.getStartDate()) && to.equals(a.getEndDate()) && rate.compareTo(a.getMonthlyRate()) == 0)
            throw ApiException.rule("Nothing changed.", Map.of("startDate", "Change the PO line, the dates or the rate."));
        String where = po.getPoNumber() + " line " + li.getLineNumber();
        if (to.isBefore(from)) throw ApiException.rule("The period ends before it starts.", Map.of("endDate", "Pick an end date on or after the start."));
        if (!to.equals(a.getEndDate()) && !to.isBefore(clock.today()))
            throw ApiException.rule("Not a past date.", Map.of("endDate", "An ended entry must end before today. For current work use Assign / Re-allocate PO."));
        // before the PO: only its lead-in month. After the PO ended is allowed: billed while the line has budget (checked once saved)
        if (from.isBefore(ProRata.earliestBillable(po.getStartDate())))
            throw ApiException.rule("Before the PO starts.", Map.of("startDate", where + " runs " + po.getStartDate() + " to " + po.getEndDate()
                    + " (work from " + ProRata.earliestBillable(po.getStartDate()) + ", the month before it starts, can be billed on it too)."));
        String endLimit = periodEndProblem(e, to);
        if (endLimit != null) throw ApiException.rule("Past the contract.", Map.of("endDate", endLimit));
        refuseOverlap(e, a.getId(), from, to);
        List<String> billed = billedOn(e, a);
        if (!billed.isEmpty())
            throw ApiException.rule("Already invoiced.", Map.of("startDate", "This entry is billed on issued invoice(s) " + String.join(", ", billed)
                    + ". Delete those invoices first, then fix it."));
        String before = a.getLineItem().getPurchaseOrder().getPoNumber() + " line " + a.getLineItem().getLineNumber() + " " + a.getStartDate() + " to " + a.getEndDate() + " at " + a.getMonthlyRate();
        if (lineChanged) { a.setLineItem(li); a.setProject(null); }
        a.setStartDate(from); a.setEndDate(to); a.setMonthlyRate(rate);
        a.setBillPastPoEnd(to.isAfter(po.getEndDate()));
        assignments.flush();
        invoiceService.getObject().checkPastPoEndBudget(a);
        String note = "";
        if (from.isBefore(e.getHireDate())) { note = "; hire date " + e.getHireDate() + " → " + from; e.setHireDate(from); }
        audit.record("PO_HISTORY_CHANGED", "Employee", id, e.getEmployeeId(), before + " → " + where + " " + from + " to " + to + " at " + rate + note);
        return detail(e);
    }

    /**
     * Removes a PO history entry entered by mistake, whatever the person's status (any ended entry, not only work added
     * later). Not their current line (see {@link #removeCurrentAssignment}), not once billed on an issued
     * invoice, and not while a cost split runs on it.
     */
    @Transactional
    public EmployeeDetail removePastAssignment(Long id, Long assignmentId, boolean extendCurrent) {
        Employee e = find(id);
        PoAssignment a = historyEntry(id, assignmentId);
        if (a.isActive())
            throw ApiException.rule("This is their current line.", Map.of("assignment", "To take " + e.getFullName()
                    + " off it, use Re-allocate PO or set their last working day."));
        String poNo = a.getLineItem().getPurchaseOrder().getPoNumber(), line = a.getLineItem().getLineNumber();
        List<String> billed = billedOn(e, a);
        if (!billed.isEmpty())
            throw ApiException.rule("Already invoiced.", Map.of("assignment", "This period is billed on issued invoice(s) " + String.join(", ", billed)
                    + ". Delete those invoices first, then remove it."));
        if (costSplits.findByEmployeeIdOrderByStartDateDescIdDesc(id).stream().anyMatch(s -> s.isActive() && s.getAssignment().getId().equals(a.getId())))
            throw ApiException.rule("A cost split runs on it.", Map.of("assignment", "Cancel the cost split on " + poNo + " line " + line + " first."));
        assignments.delete(a);
        audit.record("PO_HISTORY_REMOVED", "Employee", id, e.getEmployeeId(), poNo + " line " + line + " " + a.getStartDate() + " to " + a.getEndDate()
                + (a.getEndReason() == null ? "" : " (" + a.getEndReason() + ")"));
        audit.record("EMPLOYEE_RELEASED", "PurchaseOrder", a.getLineItem().getPurchaseOrder().getId(), poNo + " / line " + line,
                e.getEmployeeId() + " " + e.getFullName() + " " + a.getStartDate() + " to " + a.getEndDate() + " removed: entered by mistake");
        if (extendCurrent) {
            assignments.flush();
            PoAssignment current = assignments.findFirstByEmployeeIdAndActiveTrue(id)
                    .orElseThrow(() -> ApiException.rule("They have no current PO.", Map.of("assignment", e.getFullName() + " isn't on a PO now, so only the entry itself can be removed.")));
            PurchaseOrder po = current.getLineItem().getPurchaseOrder();
            if (a.getStartDate().isBefore(ProRata.earliestBillable(po.getStartDate())))
                throw ApiException.rule("Before the PO starts.", Map.of("assignment", "PO " + po.getPoNumber() + " starts on " + po.getStartDate()
                        + ", so it can't cover the time since " + a.getStartDate() + ". Remove the entry without that."));
            if (a.getStartDate().isBefore(current.getStartDate())) poService.changeAssignmentPeriod(po.getId(), current.getId(), a.getStartDate(), null);
        }
        return detail(e);
    }

    /** Checks shared by correcting and deleting the current line: allowed to move people, not billed yet, no cost split on it. */
    private void requireCorrectable(Employee e, PoAssignment a, String field) {
        if (!com.poms.security.Access.can(Permission.EMPLOYEES_MOVE))
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You don't have permission to change someone's current PO.", null);
        List<String> billed = billedOn(e, a);
        if (!billed.isEmpty())
            throw ApiException.rule("Already invoiced.", Map.of(field, "They are billed on this line on issued invoice(s) " + String.join(", ", billed)
                    + ". Delete those invoices first, or use Re-allocate PO to move them from a date."));
        if (costSplits.findByEmployeeIdOrderByStartDateDescIdDesc(e.getId()).stream().anyMatch(s -> s.isActive() && s.getAssignment().getId().equals(a.getId())))
            throw ApiException.rule("A cost split runs on it.", Map.of(field, "Cancel their cost split on this line first."));
    }

    /** Their rewards billed on this line from the entry's first month on. */
    private List<EmployeeReward> rewardsOn(Employee e, PoAssignment a) {
        java.time.YearMonth from = java.time.YearMonth.from(a.getStartDate());
        return rewards.findByEmployeeIdOrderByBillingYearDescBillingMonthDescIdDesc(e.getId()).stream()
                .filter(r -> r.getLineItem().getId().equals(a.getLineItem().getId()) && !java.time.YearMonth.of(r.getBillingYear(), r.getBillingMonth()).isBefore(from)).toList();
    }

    private static String lineName(PoLineItem li) { return li.getPurchaseOrder().getPoNumber() + " line " + li.getLineNumber(); }

    /**
     * They were put on the wrong line by mistake: the same entry goes to the right line, as if it had been there from
     * the start, so nothing of the mistake stays in the PO history (the change history says what was corrected). The
     * position they fill goes with them; when they belong in an open position instead, theirs opens again.
     */
    private void correctCurrentLine(Employee e, PoAssignment a, HistoryEntryRequest req) {
        requireCorrectable(e, a, "lineItemId");
        PoLineItem old = a.getLineItem(), target;
        VacantPosition into = null;
        if (req.vacancyId() != null) {
            into = vacancies.findById(req.vacancyId()).filter(VacantPosition::hasPo)
                    .orElseThrow(() -> ApiException.rule("Position not found.", Map.of("lineItemId", "Choose an open position that is on a PO.")));
            if (into.getStatus() != VacancyStatus.OPEN)
                throw ApiException.rule("Position is not open.", Map.of("lineItemId", into.getCode() + " is " + into.getStatus().name().toLowerCase().replace('_', ' ') + "."));
            target = into.getLineItem();
        } else {
            target = poService.findLineItem(req.lineItemId());
            if (PurchaseOrderService.available(target, poService.slotUsage()) <= 0)
                throw ApiException.rule("That line is full.", Map.of("lineItemId", "No free slot on " + lineName(target) + ". Pick an open position on it, or another line."));
        }
        PurchaseOrder po = target.getPurchaseOrder(), oldPo = old.getPurchaseOrder();
        if (po.getStatus() != PoStatus.ACTIVE) throw ApiException.rule("That PO is closed.", Map.of("lineItemId", "PO " + po.getPoNumber() + " is closed."));
        LocalDate from = req.startDate() != null ? req.startDate() : a.getStartDate(), oldFrom = a.getStartDate();
        if (from.isBefore(ProRata.earliestBillable(po.getStartDate())))
            throw ApiException.rule("Before the PO starts.", Map.of("startDate", "PO " + po.getPoNumber() + " starts on " + po.getStartDate()
                    + ": pick a start from " + ProRata.earliestBillable(po.getStartDate()) + " on."));
        if (from.isBefore(oldFrom) && from.isBefore(e.getHireDate()))
            throw ApiException.rule("Before the hire date.", Map.of("startDate", e.getFullName() + " was hired on " + e.getHireDate() + "."));
        if (from.isAfter(po.getEndDate())) throw ApiException.rule("After the PO ends.", Map.of("startDate", "PO " + po.getPoNumber() + " ends on " + po.getEndDate() + "."));
        if (e.getLastWorkingDay() != null && from.isAfter(e.getLastWorkingDay()))
            throw ApiException.rule("After the last working day.", Map.of("startDate", "Their last working day is " + e.getLastWorkingDay() + "."));
        refuseOverlap(e, a.getId(), from, LocalDate.MAX);

        java.math.BigDecimal oldRate = a.getMonthlyRate();
        java.math.BigDecimal rate = req.monthlyRate() != null && com.poms.security.Access.seesUnitPrice() ? req.monthlyRate()
                : into != null && into.getMonthlyRate() != null ? into.getMonthlyRate() : target.getMonthlyRate();
        List<EmployeeReward> moved = rewardsOn(e, a);
        // whoever replaces them on that line (they are leaving) follows them
        List<VacantPosition> replacing = vacancies.findLiveByVacatedById(e.getId()).stream()
                .filter(v -> v.hasPo() && v.getLineItem().getId().equals(old.getId())).toList();
        List<String> notes = new ArrayList<>();
        for (VacantPosition v : vacancies.findByFilledById(e.getId())) {
            if (v.getStatus() != VacancyStatus.FILLED || !v.hasPo() || !v.getLineItem().getId().equals(old.getId())) continue;
            if (into != null) { v.reopen(); notes.add("position " + v.getCode() + " is open again"); }
            else { moveTo(v, target, rate); notes.add("position " + v.getCode() + " moved with them"); }
        }
        for (VacantPosition v : replacing) { moveTo(v, target, rate); notes.add("replacement " + v.getCode() + " moved with them"); }
        Project project = into != null ? into.getProject() : null;
        a.setLineItem(target);
        a.setPastEndUntil(null);
        a.setProject(project != null && ClientService.sameClient(project, po) && !project.getId().equals(po.getProject().getId()) ? project : null);
        a.setStartDate(from);
        a.setMonthlyRate(rate);
        moved.forEach(r -> r.setLineItem(target));
        if (!moved.isEmpty()) notes.add(moved.size() + " reward(s) moved with them");
        if (into != null) { into.fill(e, from); notes.add("fills position " + into.getCode()); }
        assignments.flush();

        String what = lineName(old) + " from " + oldFrom + " at " + oldRate + " → " + lineName(target) + " from " + from + " at " + rate;
        String why = Normalizer.isBlank(req.reason()) ? "" : "; reason: " + req.reason().trim();
        audit.record("PO_CORRECTED", "Employee", e.getId(), e.getEmployeeId(), "Was on the wrong PO line: " + what + (notes.isEmpty() ? "" : "; " + String.join(", ", notes)) + why);
        String who = e.getEmployeeId() + " " + e.getFullName();
        audit.record("EMPLOYEE_RELEASED", "PurchaseOrder", oldPo.getId(), oldPo.getPoNumber() + " / line " + old.getLineNumber(), who + " was on it by mistake: corrected to " + lineName(target) + why);
        audit.record("EMPLOYEE_ASSIGNED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + target.getLineNumber(), who + " from " + from + " (corrected from " + lineName(old) + ")" + why);
    }

    private static void moveTo(VacantPosition v, PoLineItem target, java.math.BigDecimal rate) {
        v.setLineItem(target);
        v.setMonthlyRate(rate);
        if (v.getProject() != null && !ClientService.sameClient(v.getProject(), target.getPurchaseOrder())) v.setProject(null);
    }

    /**
     * Deletes their current line, given by mistake, when the right one isn't known yet. They keep their position, which
     * waits for a PO again (the same as when a whole PO is deleted): assigning a PO line to it puts them on that line.
     */
    @Transactional
    public EmployeeDetail removeCurrentAssignment(Long id, Long assignmentId) {
        Employee e = find(id);
        PoAssignment a = historyEntry(id, assignmentId);
        if (!a.isActive()) throw ApiException.rule("This isn't their current line.", Map.of("assignment", "Reload the page: their PO has changed."));
        requireCorrectable(e, a, "assignment");
        PoLineItem li = a.getLineItem();
        PurchaseOrder po = li.getPurchaseOrder();
        if (!rewardsOn(e, a).isEmpty()) throw ApiException.rule("Rewards are billed on it.", Map.of("assignment", "Delete their rewards on this line first, or correct the PO instead."));
        Project project = a.effectiveProject();
        VacantPosition held = null;
        for (VacantPosition v : vacancies.findByFilledById(id))
            if (v.getStatus() == VacancyStatus.FILLED && v.hasPo() && v.getLineItem().getId().equals(li.getId())) { held = v; break; }
        if (held == null) {
            held = new VacantPosition(null, a.getMonthlyRate(), e.getRole() != null ? e.getRole() : li.getDescription(), null, a.getStartDate());
            held.setProject(project);
            held.setTeam(e.getTeam());
            held.setPositionBudget(e.getPositionBudget());
            held.setNotes("Was on " + lineName(li) + " by mistake; assign the right PO line");
            held.fill(e, a.getStartDate());
            vacancies.save(held);
        } else {
            if (held.getProject() == null) held.setProject(project);
            held.setLineItem(null);
        }
        assignments.delete(a);
        assignments.flush();
        audit.record("PO_HISTORY_REMOVED", "Employee", id, e.getEmployeeId(), "Current PO deleted, given by mistake: " + lineName(li) + " from " + a.getStartDate() + " at " + a.getMonthlyRate()
                + "; waits for a PO (position " + held.getCode() + ")");
        audit.record("EMPLOYEE_RELEASED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + li.getLineNumber(), e.getEmployeeId() + " " + e.getFullName() + " was on it by mistake: removed");
        return detail(e);
    }

    /**
     * Permanently deletes an employee entered by mistake: their assignments go, a vacancy they filled is
     * re-opened, and replacement vacancies they triggered are removed (or kept, if already filled).
     * Refused when the employee has been billed on an issued invoice - set a last working day instead.
     */
    @Transactional
    public void delete(Long id) {
        Employee e = find(id);
        if (visibility.hasHiddenHistory(id))
            throw ApiException.rule("Part of their history is at a client you don't have access to. Ask an administrator to delete them.");
        List<String> billed = invoices.findNumbersByEmployeeCode(e.getEmployeeId());
        if (!billed.isEmpty())
            throw ApiException.rule(e.getEmployeeId() + " is billed on issued invoice(s) " + String.join(", ", billed)
                    + ", so the record must be kept. Set a last working day instead, or delete those invoices first.");
        List<String> notes = new ArrayList<>();
        for (VacantPosition v : vacancies.findByFilledById(id)) {
            v.reopen();
            notes.add("vacancy " + v.getCode() + " re-opened");
        }
        for (VacantPosition v : vacancies.findByVacatedById(id)) {
            if (v.getStatus() == VacancyStatus.FILLED) v.setVacatedBy(null);
            else { vacancies.delete(v); notes.add("vacancy " + v.getCode() + " removed"); }
        }
        rewards.deleteAll(rewards.findByEmployeeIdOrderByBillingYearDescBillingMonthDescIdDesc(id));
        salaryChanges.deleteAll(salaryChanges.findByEmployeeIdOrderByEffectiveDateDescIdDesc(id));
        assignments.deleteAll(assignments.findByEmployeeIdOrderByStartDateDesc(id));
        employees.delete(e);
        employees.flush();
        audit.record("EMPLOYEE_DELETED", "Employee", id, e.getEmployeeId(),
                e.getFullName() + " (" + e.getStatus() + ")" + (notes.isEmpty() ? "" : "; " + String.join(", ", notes)));
    }

    @Transactional
    public EmployeeDetail update(Long id, UpdateEmployeeRequest req) {
        Employee e = find(id);
        // while the hiring date isn't known the placeholder stays; a date entered here is set as the real one (below)
        LocalDate settingHire = e.isHireDatePending() ? req.hireDate() : null;
        LocalDate hire = e.isHireDatePending() ? e.getHireDate() : req.hireDate();
        if (hire == null) throw ApiException.rule("Hire date is required.", Map.of("hireDate", "Enter the hire date."));
        if (e.getStatus() == EmployeeStatus.RESIGNED && !com.poms.security.Access.can(Permission.ADMIN))
            throw ApiException.rule("Resigned profiles are read-only.", Map.of("employee",
                    e.getEmployeeId() + " has resigned: only an administrator can correct the profile."));
        String oldCode = e.getEmployeeId();
        String newCode = Normalizer.isBlank(req.employeeId()) ? oldCode : Normalizer.employeeId(req.employeeId());
        boolean codeChanged = !newCode.equals(oldCode);
        if (codeChanged) {
            if (!newCode.matches("^[A-Z0-9][A-Z0-9_-]{1,29}$"))
                throw ApiException.rule("Invalid Employee ID.", Map.of("employeeId", "Use letters, digits, '-' or '_' (e.g. 2186 or EMP-1042)."));
            List<String> billed = invoices.findNumbersByEmployeeCode(oldCode);
            if (!billed.isEmpty())
                throw ApiException.rule("Employee ID is on issued invoices.", Map.of("employeeId",
                        oldCode + " already appears on issued invoice(s) " + String.join(", ", billed) + ", so the ID can't change."));
        }
        // Fields this user's role can't see come back empty, so keep what's stored instead of saving the blanks.
        boolean seesContacts = com.poms.security.Access.seesContacts(), seesSalary = com.poms.security.Access.seesSalary(),
                seesBudget = com.poms.security.Access.seesBudget();
        String email = seesContacts ? req.email() : e.getEmail();
        String phone = seesContacts ? req.phone() : e.getPhone();
        java.math.BigDecimal salary = seesSalary ? req.monthlySalary() : e.getMonthlySalary();
        java.math.BigDecimal budget = e.getPositionBudget();

        // each group of fields needs its own permission: only what actually changes is checked
        checkFieldPermissions(e, req, newCode, settingHire != null ? settingHire : hire, email, phone, salary, seesBudget);

        UniquenessResult u = checkUnique(codeChanged ? newCode : null, email, phone, id);
        if (!u.available()) throw ApiException.conflict("Duplicate employee data detected.", u.conflicts());
        if (e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(hire))
            throw ApiException.rule("Invalid hire date.", Map.of("hireDate", "Hire date cannot be after the last working day."));

        LocalDate oldHire = e.getHireDate();
        LocalDate oldResigned = e.getResignedOn();
        if (codeChanged) { e.setEmployeeId(newCode); e.setSystemEmployeeId(false); }
        apply(e, req.fullName(), email, phone, req.role(), hire, salary,
                req.skills(), req.experienceYears());
        applyExtra(e, req.extra());
        if (!seesBudget) e.setPositionBudget(budget);
        // Keep the first assignment aligned with a corrected hire date.
        if (!oldHire.equals(hire)) alignFirstAssignment(e, oldHire, hire);
        if (settingHire != null) setHireDate(id, settingHire);
        audit.record("EMPLOYEE_UPDATED", "Employee", id, e.getEmployeeId(),
                e.getFullName() + (codeChanged ? "; Employee ID " + oldCode + " → " + newCode : ""));
        // A resignation date entered (or changed) here is the last working day: Resigned once it has passed
        // (Resigning until then), with the contract ending on it.
        if (e.getResignedOn() != null && !e.getResignedOn().equals(oldResigned) && !e.getResignedOn().equals(e.getLastWorkingDay()))
            applyResignationDate(e, e.getResignedOn());
        // the resignation date was removed: not leaving after all, back to Hired
        if (oldResigned != null && e.getResignedOn() == null && e.getStatus() != EmployeeStatus.HIRED)
            return withdrawResignation(id).employee();
        return detail(e);
    }

    /** The PO allocation that starts with their hiring date follows it. */
    private void alignFirstAssignment(Employee e, LocalDate oldHire, LocalDate hire) {
            Long id = e.getId();
            List<PoAssignment> all = assignments.findByEmployeeIdOrderByStartDateDesc(id);
            PoAssignment first = all.stream().filter(a -> a.getStartDate().equals(oldHire)).findFirst().orElse(null);
            PurchaseOrder firstPo = first == null ? null : first.getLineItem().getPurchaseOrder();
            if (first != null && all.size() == 1 && first.isActive() && hire.isAfter(firstPo.getEndDate()) && hire.isAfter(clock.today())) {
                // not joined yet and now starting after the PO ends: the PO has nothing to do with it any more, so
                // their allocation goes and the position they hold waits for a PO (as when hiring before a PO)
                VacantPosition held = vacancies.findByFilledById(id).stream().filter(v -> v.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
                if (held == null) {
                    held = new VacantPosition(first.getLineItem(), first.getMonthlyRate(), e.getRole(), null, clock.today());
                    held.setTeam(e.getTeam());
                    held.setPositionBudget(e.getPositionBudget());
                }
                if (held.getProject() == null) held.setProject(first.effectiveProject());
                held.setMonthlyRate(first.getMonthlyRate());
                held.setLineItem(null);
                vacancies.save(held);
                held.fill(e, hire);
                assignments.delete(first);
                audit.record("EMPLOYEE_NEEDS_PO", "Employee", id, e.getEmployeeId(),
                        "Hiring date " + hire + " is after PO " + firstPo.getPoNumber() + " ends (" + firstPo.getEndDate() + "): taken off it, needs a PO line (position " + held.getCode() + ")");
            } else if (first != null) first.setStartDate(hire);
    }

    /**
     * Set, change or clear (null = not known yet) the hiring date of someone waiting to join. Changed, their PO allocation
     * starts with it; cleared, they come off the PO line and only hold the position, as when hired without a date.
     */
    @Transactional
    public void moveHireDate(Long id, LocalDate date) {
        Employee e = find(id);
        LocalDate today = clock.today();
        if (e.isHireDatePending()) { if (date != null) setHireDate(id, date); return; }
        if (!e.isWaitingToJoin(today) && !e.getHireDate().equals(today))
            throw ApiException.rule("They have already joined.", Map.of("hireDate", "Correct the hiring date with Edit on the profile."));
        LocalDate old = e.getHireDate();
        if (date != null && e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(date))
            throw ApiException.rule("Invalid hire date.", Map.of("hireDate", "Hire date cannot be after the last working day."));
        boolean usualEnd = Objects.equals(e.getContractEndDate(), defaultContractEnd(old, today));   // not one agreed on its own
        if (date != null) {
            e.setHireDate(date);
            alignFirstAssignment(e, old, date);
            if (usualEnd) e.setContractEndDate(defaultContractEnd(date, today));
        } else {
            VacantPosition held = vacancies.findByFilledById(id).stream().filter(v -> v.getStatus() == VacancyStatus.FILLED)
                    .max(Comparator.comparing(VacantPosition::getId)).orElseThrow(() -> ApiException.rule("They hold no position: change the date on their profile."));
            for (PoAssignment a : assignments.findByEmployeeIdOrderByStartDateDesc(id)) {
                if (!a.isActive() || a.getStartDate().isBefore(old)) continue;
                if (held.getProject() == null) held.setProject(a.effectiveProject());
                held.setMonthlyRate(a.getMonthlyRate());
                held.setLineItem(a.getLineItem());
                assignments.delete(a);
            }
            held.fill(e, today);
            e.setHireDate(today);
            e.setHireDatePending(true);
            if (usualEnd) e.setContractEndDate(null);
        }
        audit.record("HIRE_DATE_SET", "Employee", id, e.getEmployeeId(), e.getFullName() + ": hiring date " + old + " → " + (date == null ? "not known yet" : date) + ", from the Talent Pool");
    }

    // ================================================================== a hiring date that wasn't known when the position was filled

    /**
     * Sets the hiring date of someone who filled a position before it was known: they go on the position's PO line
     * from that day (billing starts then), the contract end defaults from it, and the reminders stop.
     */
    @Transactional
    public EmployeeDetail setHireDate(Long id, LocalDate date) {
        Employee e = find(id);
        if (!e.isHireDatePending()) throw ApiException.rule("The hiring date is already set.", Map.of("hireDate", "Change it with Edit on the profile."));
        if (date == null) throw ApiException.rule("Choose the hiring date.", Map.of("hireDate", "Pick a date."));
        if (e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(date))
            throw ApiException.rule("Invalid hire date.", Map.of("hireDate", "Hire date cannot be after the last working day."));
        VacantPosition held = vacancies.findByFilledById(e.getId()).stream()
                .filter(v -> v.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
        String where = "";
        if (held != null && held.hasPo() && assignments.findFirstByEmployeeIdAndActiveTrue(e.getId()).isEmpty()) {
            PoLineItem li = held.getLineItem();
            PurchaseOrder po = li.getPurchaseOrder();
            LocalDate from = date.isBefore(po.getStartDate()) ? po.getStartDate() : date;
            if (from.isAfter(po.getEndDate())) {
                // the hiring date stands on its own: they join after this PO ends, so they can't be billed on it.
                // The position leaves that PO and waits for one (same as hiring before the PO arrives); assigning
                // a PO line to it later puts them on that line from their hiring date.
                if (held.getProject() == null) held.setProject(held.effectiveProject());
                held.setLineItem(null);
                where = "; joins after PO " + po.getPoNumber() + " ends (" + po.getEndDate() + "), so the position now waits for a PO";
                audit.record("EMPLOYEE_NEEDS_PO", "Employee", e.getId(), e.getEmployeeId(),
                        "Hiring date " + date + " is after PO " + po.getPoNumber() + " ends: needs a PO line (position " + held.getCode() + ")");
            } else {
            PoAssignment a = new PoAssignment(e, li, from, held.getMonthlyRate() != null ? held.getMonthlyRate() : li.getMonthlyRate());
            a.setProject(held.getProject());
            assignments.save(a);
            where = "; on " + po.getPoNumber() + " / line " + li.getLineNumber() + " from " + from;
            audit.record("EMPLOYEE_ASSIGNED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + li.getLineNumber(),
                    e.getEmployeeId() + " " + e.getFullName() + " billed from " + from + " (hiring date set, vacancy " + held.getCode() + ")");
            }
        }
        if (held != null) held.fill(e, date);
        e.setHireDate(date);
        e.setHireDatePending(false);
        if (e.getContractEndDate() == null) e.setContractEndDate(defaultContractEnd(date, clock.today()));
        hireDateReminders.deleteByEmployeeId(e.getId());
        audit.record("HIRE_DATE_SET", "Employee", e.getId(), e.getEmployeeId(), e.getFullName() + ": hiring date " + date + where);
        return detail(e);
    }

    // ================================================================== resignation (Module C)

    /**
     * Set, change or remove the Last Working Day.
     * <ul>
     *   <li>LWD set -> status RESIGNING (or RESIGNED immediately if the date is already in the past).</li>
     *   <li>requireReplacement = true -> a Vacant Position is created on the same PO line item with the same rate.</li>
     *   <li>requireReplacement = false -> any open replacement vacancy for this person is cancelled; the slot is
     *       released when the LWD passes.</li>
     *   <li>LWD removed -> back to HIRED, open replacement vacancies cancelled.</li>
     * </ul>
     */
    @Transactional
    public LifecycleChange setLastWorkingDay(Long id, LastWorkingDayRequest req) {
        Employee e = find(id);
        LocalDate today = clock.today();
        List<String> messages = new ArrayList<>();
        VacantPosition created = null;

        if (e.getStatus() == EmployeeStatus.RESIGNED)
            throw ApiException.rule("Employee has already resigned.", Map.of("lastWorkingDay",
                    e.getEmployeeId() + " resigned on " + e.getLastWorkingDay() + "; the record is retained read-only for audit."));

        LocalDate lwd = req.lastWorkingDay();
        List<VacantPosition> openFromThisEmployee = vacancies.findLiveByVacatedById(e.getId());

        if (lwd == null) {
            e.setLastWorkingDay(null);
            e.setReplacementRequested(null);
            // no longer leaving: the contract goes back to its yearly term
            LocalDate term = defaultContractEnd(e.getHireDate(), today);
            if (!Objects.equals(term, e.getContractEndDate())) { e.setContractEndDate(term); messages.add("Contract end back to " + term + "."); }
            if (e.getStatus() == EmployeeStatus.RESIGNING) {
                e.setStatus(EmployeeStatus.HIRED);
                messages.add("Last working day removed - " + e.getEmployeeId() + " is back to HIRED.");
                e.setExitType(null);
            }
            // not leaving after all: the replacement vacancy opened for them (never filled) goes away, as do the reminders
            e.setResignationRecordedOn(null);
            lwdReminders.deleteByEmployeeId(e.getId());
            for (VacantPosition v : openFromThisEmployee) {
                messages.add("Replacement vacancy " + v.getCode() + " removed.");
                if (v.hasPo()) {
                    PurchaseOrder po = v.getLineItem().getPurchaseOrder();
                    audit.record("VACANCY_REMOVED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + v.getLineItem().getLineNumber(),
                            "vacancy " + v.getCode() + " removed: " + e.getEmployeeId() + "'s resignation was undone");
                }
                vacancies.delete(v);
            }
            audit.record("LWD_REMOVED", "Employee", id, e.getEmployeeId(), String.join(" ", messages));
            return new LifecycleChange(detail(e), null, messages);
        }

        if (lwd.isBefore(e.getHireDate()))
            throw ApiException.rule("Invalid last working day.", Map.of("lastWorkingDay", "Last working day cannot be before the hire date (" + e.getHireDate() + ")."));

        PoAssignment active = assignments.findFirstByEmployeeIdAndActiveTrue(e.getId()).orElse(null);
        EmployeeStatus before = e.getStatus();
        boolean wasMissing = before == EmployeeStatus.RESIGNING && e.getLastWorkingDay() == null;
        e.setLastWorkingDay(lwd);
        e.setStatus(EmployeeStatus.RESIGNING);
        if (before != EmployeeStatus.RESIGNING)
            messages.add("Status changed " + before + " -> RESIGNING (last working day " + lwd + ").");
        else if (wasMissing)
            messages.add("Last working day set to " + lwd + ".");
        else
            messages.add("Last working day updated to " + lwd + ".");
        // someone who resigns: the contract ends on the last working day
        if (!lwd.equals(e.getContractEndDate())) { e.setContractEndDate(lwd); messages.add("Contract end set to " + lwd + "."); }

        // The replacement decision is taken once, when the resignation is first recorded. Moving the date later keeps
        // it; to stop a replacement the vacancy itself is cancelled.
        Boolean decision = req.requireReplacement();
        boolean decided = before == EmployeeStatus.RESIGNING && e.getReplacementRequested() != null;
        if (decided) {
            if (decision != null && !decision.equals(e.getReplacementRequested()))
                messages.add("Replacement decision kept (" + (e.getReplacementRequested() ? "Yes" : "No") + "): changing the last working day doesn't change it. "
                        + (e.getReplacementRequested() ? "Cancel the vacancy itself to stop the replacement." : "Open a position on the line if a replacement is needed."));
            decision = null;
        }

        if (Boolean.TRUE.equals(decision)) {
            e.setReplacementRequested(true);
            VacantPosition alreadyFilled = vacancies.findByVacatedById(e.getId()).stream()
                    .filter(v -> v.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
            if (!openFromThisEmployee.isEmpty()) {
                openFromThisEmployee.forEach(v -> v.setAvailableFrom(lwd.plusDays(1)));
            } else if (alreadyFilled != null) {
                messages.add("Replacement already hired: vacancy " + alreadyFilled.getCode() + " was filled by "
                        + who(alreadyFilled.getFilledBy()) + ", so no new vacancy is opened.");
            } else {
                if (active == null)
                    throw ApiException.rule("No active PO allocation to back-fill.", Map.of("lastWorkingDay",
                            e.getEmployeeId() + " has no active PO line item, so no vacancy can be created."));
                checkDuplicateVacancy(active.getLineItem(), req.allowDuplicateVacancy());
                created = vacancies.save(new VacantPosition(active.getLineItem(), active.getMonthlyRate(), e.getRole(), e, lwd.plusDays(1)));
                created.setProject(active.getProject());
                PurchaseOrder po = active.getLineItem().getPurchaseOrder();
                messages.add("Vacant position created on " + po.getPoNumber() + " / line " + active.getLineItem().getLineNumber()
                        + " (available from " + lwd.plusDays(1) + ").");
            }
        } else if (decision == null) {
            // date change (or no decision given): the open replacement vacancy follows the new date
            for (VacantPosition v : openFromThisEmployee) {
                v.setAvailableFrom(lwd.plusDays(1));
                messages.add("Replacement vacancy " + v.getCode() + " kept, now available from " + lwd.plusDays(1) + ".");
            }
        } else if (Boolean.FALSE.equals(decision)) {
            e.setReplacementRequested(false);
            for (VacantPosition v : openFromThisEmployee) {
                v.setStatus(VacancyStatus.CANCELLED);
                messages.add("Replacement vacancy " + v.getCode() + " cancelled - allocation will be released after " + lwd + ".");
            }
            if (openFromThisEmployee.isEmpty()) messages.add("No replacement - the PO slot is released after " + lwd + ".");
        }

        // LWD already in the past -> resign immediately (same rule the daily job applies).
        if (today.isAfter(lwd)) {
            e.setStatus(EmployeeStatus.RESIGNED);
            if (active != null) active.close(lwd, "RESIGNED");
            messages.add(e.getEmployeeId() + " moved to RESIGNED because the last working day has already passed.");
        }
        audit.record("LWD_SET", "Employee", id, e.getEmployeeId(), String.join(" ", messages));
        if (created != null) {
            PurchaseOrder po = created.getLineItem().getPurchaseOrder();
            audit.record("VACANCY_CREATED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + created.getLineItem().getLineNumber(),
                    "vacancy " + created.getCode() + " to replace " + e.getEmployeeId() + ", available from " + created.getAvailableFrom());
        }
        return new LifecycleChange(detail(e), DtoMapper.vacancy(created, clock.today()), messages);
    }

    /**
     * Not leaving after all (the resignation date was removed): back to Hired as a working employee. Resigning people
     * simply lose the last working day; someone already Resigned (administrators only) also goes back on the PO line
     * they left, so billing, invoices, reports and headcount count them again. The contract returns to its yearly
     * term, the unfilled replacement vacancy and the reminders go, and the resignation date, reason and exit type are cleared.
     * A replacement who was already hired stays (both are then on the line).
     */
    @Transactional
    public LifecycleChange withdrawResignation(Long id) {
        Employee e = find(id);
        List<String> messages = new ArrayList<>();
        if (e.getStatus() == EmployeeStatus.HIRED) {
            if (e.getResignedOn() != null || e.getResignationReason() != null) {
                e.setResignedOn(null); e.setResignationReason(null); e.setExitType(null);
                messages.add("Resignation details cleared.");
            }
            return new LifecycleChange(detail(e), null, messages);
        }
        if (!com.poms.security.Access.can(Permission.EMPLOYEES_RESIGN))
            throw ApiException.rule("Not allowed.", Map.of("resignedOn", "Undoing a resignation needs the permission to record resignations."));
        if (e.getStatus() == EmployeeStatus.RESIGNED) {
            if (!com.poms.security.Access.can(Permission.ADMIN))
                throw ApiException.rule("Resigned profiles are read-only.", Map.of("resignedOn",
                        e.getEmployeeId() + " has already left: only an administrator can undo the resignation."));
            List<PoAssignment> list = assignments.findByEmployeeIdOrderByStartDateDesc(e.getId());
            if (list.stream().noneMatch(PoAssignment::isActive)) {
                LocalDate lwd = e.getLastWorkingDay();
                list.stream().filter(a -> "RESIGNED".equals(a.getEndReason()))
                        .filter(a -> lwd == null || lwd.equals(a.getEndDate()))
                        .max(Comparator.comparing(PoAssignment::getStartDate))
                        .ifPresent(a -> {
                            a.reopen();
                            messages.add("Back on " + a.getLineItem().getPurchaseOrder().getPoNumber() + " / line " + a.getLineItem().getLineNumber() + ".");
                        });
            }
            e.setStatus(EmployeeStatus.RESIGNING);   // the step below takes Resigning back to Hired
        }
        vacancies.findByVacatedById(e.getId()).stream().filter(v -> v.getStatus() == VacancyStatus.FILLED).findFirst()
                .ifPresent(v -> messages.add("Note: " + who(v.getFilledBy()) + " was already hired as their replacement and stays on the line."));
        LifecycleChange undone = setLastWorkingDay(id, new LastWorkingDayRequest(null, null));
        messages.addAll(0, undone.messages());
        e.setResignedOn(null);
        e.setResignationReason(null);
        e.setExitType(null);
        audit.record("RESIGNATION_WITHDRAWN", "Employee", id, e.getEmployeeId(), e.getFullName() + " is not leaving: back to Hired. " + String.join(" ", messages));
        return new LifecycleChange(detail(e), null, messages);
    }

    /**
     * Resigned, but the last working day isn't known yet: Resigning with no LWD. They stay on their PO line (billed
     * as usual) and the profile and the "missing LWD" notification remind people to set the date. Removing the
     * resignation (an empty LWD) takes them back to Hired.
     */
    @Transactional
    public LifecycleChange resign(Long id, ResignRequest req) {
        Employee e = find(id);
        if (e.getStatus() == EmployeeStatus.RESIGNED)
            throw ApiException.rule("Employee has already resigned.", Map.of("status", e.getEmployeeId() + " has already left."));
        if (e.getStatus() == EmployeeStatus.RESIGNING)
            throw ApiException.rule("Already resigning.", Map.of("status", e.getEmployeeId() + " is already marked as resigning"
                    + (e.getLastWorkingDay() == null ? "; set the last working day." : " (last working day " + e.getLastWorkingDay() + ").")));
        List<String> messages = new ArrayList<>();
        VacantPosition created = null;
        boolean replace = Boolean.TRUE.equals(req.requireReplacement());
        if (replace) {
            // the replacement starts the day after the last working day: unknown yet, so no date until it is set
            PoAssignment active = assignments.findFirstByEmployeeIdAndActiveTrue(e.getId()).orElse(null);
            if (active == null)
                throw ApiException.rule("No active PO allocation to back-fill.", Map.of("requireReplacement",
                        e.getEmployeeId() + " has no active PO line item, so no vacancy can be opened. Choose No, or assign them to a PO first."));
            if (vacancies.findLiveByVacatedById(e.getId()).isEmpty()) {
                checkDuplicateVacancy(active.getLineItem(), req.allowDuplicateVacancy());
                created = vacancies.save(new VacantPosition(active.getLineItem(), active.getMonthlyRate(), e.getRole(), e, null));
                created.setProject(active.getProject());
                messages.add("Vacant position opened on " + active.getLineItem().getPurchaseOrder().getPoNumber() + " / line "
                        + active.getLineItem().getLineNumber() + ": available from the day after the last working day, once it is set.");
            }
        }
        e.setStatus(EmployeeStatus.RESIGNING);
        e.setReplacementRequested(replace);
        e.setResignationRecordedOn(clock.today());
        String reason = blankToNull(req.reason());
        if (reason != null) e.setResignationReason(reason);
        e.setExitType(null);   // a resignation, not a contract end
        messages.add(0, e.getEmployeeId() + " marked as resigned. Set the last working day as soon as it is known.");
        if (!replace) messages.add("No replacement: the PO slot is released after the last working day.");
        audit.record("RESIGNATION_RECORDED", "Employee", id, e.getEmployeeId(), e.getFullName() + " resigned; last working day not set yet"
                + (reason != null ? " (reason: " + reason + ")" : "") + "; replacement " + (replace ? "requested" : "not needed"));
        if (created != null) {
            PurchaseOrder po = created.getLineItem().getPurchaseOrder();
            audit.record("VACANCY_CREATED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + created.getLineItem().getLineNumber(),
                    "vacancy " + created.getCode() + " to replace " + e.getEmployeeId() + ", from the day after their last working day (not set yet)");
        }
        return new LifecycleChange(detail(e), DtoMapper.vacancy(created, clock.today()), messages);
    }

    /**
     * A candidate waiting to join turned the offer down: Dropped (kept read-only like a resigned person, with the reason).
     * Their PO allocation, which hasn't started, is removed, and the position they filled is opened again, now replacing
     * them, so it shows on Opened Positions to be filled once more.
     */
    @Transactional
    public LifecycleChange drop(Long id, com.poms.web.dto.EmployeeDtos.DropRequest req) {
        Employee e = find(id);
        LocalDate today = clock.today();
        if (!e.isWaitingToJoin(today))
            throw ApiException.rule("Only a candidate waiting to join can drop the offer.", Map.of("status", e.isDropped()
                    ? who(e) + " has already dropped the offer."
                    : who(e) + " has already joined (hire date " + e.getHireDate() + "): record a resignation instead."));
        String reason = blankToNull(req.reason());
        if (reason == null) throw ApiException.rule("Give the reason.", Map.of("reason", "Why did they drop the offer?"));
        List<String> messages = new ArrayList<>();

        // the position comes back: the one they filled, or else the PO line slot they were put on. They never worked
        // here, so it isn't a replacement for them: it is what it was before (vacant, or still replacing whoever left it)
        VacantPosition filled = vacancies.findByFilledById(id).stream().filter(v -> v.getStatus() == VacancyStatus.FILLED)
                .max(Comparator.comparing(VacantPosition::getId)).orElse(null);
        List<PoAssignment> upcoming = assignments.findByEmployeeIdOrderByStartDateDesc(id).stream()
                .filter(a -> a.isActive() && a.getStartDate().isAfter(today)).toList();
        PoAssignment slot = upcoming.isEmpty() ? null : upcoming.get(0);
        VacantPosition again = null;
        if (filled != null) {
            LocalDate from = filled.getAvailableFrom() != null && filled.getAvailableFrom().isAfter(today) ? filled.getAvailableFrom() : today;
            again = new VacantPosition(filled.getLineItem(), filled.getMonthlyRate(), filled.getRole(), filled.getVacatedBy(), from);
            again.setProject(filled.getProject());
            if (filled.getTeam() != null) again.setTeam(filled.getTeam());
            again.setPositionBudget(filled.getPositionBudget());
        } else if (slot != null) {
            again = new VacantPosition(slot.getLineItem(), slot.getMonthlyRate(), e.getRole(), null, today);
            again.setProject(slot.getProject());
            again.setPositionBudget(e.getPositionBudget());
        }
        if (again != null) {
            again.setNotes(("Opened again: " + e.getFullName() + " dropped the offer (" + reason + ")").substring(0, Math.min(500,
                    ("Opened again: " + e.getFullName() + " dropped the offer (" + reason + ")").length())));
            again = vacancies.save(again);
            // from the Talent Pool: the others there go on with the position under its new ID
            if (filled != null) talent.moveRunning(filled.getId(), again.getId());
            messages.add("Position " + again.getCode() + " (" + again.getRole() + ") is open again"
                    + (again.getVacatedBy() != null ? ", replacing " + again.getVacatedBy().getFullName() : " as a vacant position")
                    + (again.hasPo() ? " on " + again.getLineItem().getPurchaseOrder().getPoNumber() + " / line " + again.getLineItem().getLineNumber() : "") + ".");
        } else messages.add("They weren't on a position or PO line, so no position was opened again.");

        // they never started: the allocation goes, so nothing is billed or counted for them
        for (PoAssignment a : upcoming) {
            Project at = a.getProject() != null ? a.getProject() : a.getLineItem().getPurchaseOrder().getProject();
            if (at.getClient() != null) e.setPlacementClientId(at.getClient().getId());   // still that client's candidate
            messages.add("Removed from " + a.getLineItem().getPurchaseOrder().getPoNumber() + " / line " + a.getLineItem().getLineNumber() + ".");
            assignments.delete(a);
        }
        e.setStatus(EmployeeStatus.RESIGNED);
        e.setExitType(Employee.DROPPED);
        e.setResignedOn(today);
        e.setResignationRecordedOn(today);
        e.setResignationReason(reason);
        e.setReplacementRequested(null);   // nobody replaces someone who never joined
        messages.add(0, e.getFullName() + " (" + e.getEmployeeId() + ") dropped the offer.");
        audit.record("CANDIDATE_DROPPED", "Employee", id, e.getEmployeeId(), e.getFullName() + " dropped the offer before joining (reason: "
                + reason + "); " + String.join(" ", messages.subList(1, messages.size())));
        if (again != null && again.hasPo()) {
            PurchaseOrder po = again.getLineItem().getPurchaseOrder();
            audit.record("VACANCY_CREATED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + again.getLineItem().getLineNumber(),
                    "vacancy " + again.getCode() + " open again: " + e.getEmployeeId() + " dropped the offer");
        }
        return new LifecycleChange(detail(e), DtoMapper.vacancy(again, today), messages);
    }

    /**
     * Set or change the company e-mail (blank removes it). Needs "Contact details"; must be a valid address and not
     * used by another employee.
     */
    @Transactional
    public EmployeeDetail setWorkEmail(Long id, String value) {
        if (!com.poms.security.Access.can(Permission.EDIT_CONTACTS) && !com.poms.security.Access.can(Permission.ADMIN))
            throw new org.springframework.security.access.AccessDeniedException("Changing the work e-mail needs the \"Contact details\" permission.");
        Employee e = find(id);
        String v = value == null ? "" : value.trim();
        if (!v.isEmpty() && !v.matches("^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$"))
            throw ApiException.rule("Invalid work e-mail.", Map.of("workEmail", "Enter a valid address, e.g. name@company.com."));
        if (v.length() > 255) throw ApiException.rule("Invalid work e-mail.", Map.of("workEmail", "At most 255 characters."));
        String n = v.isEmpty() ? null : Normalizer.email(v);
        if (n != null) employees.findByWorkEmailNormalized(n).filter(o -> !o.getId().equals(id)).ifPresent(o -> {
            throw ApiException.rule("Work e-mail already used.", Map.of("workEmail", "Already the work e-mail of " + (visibility.seesEmployee(o.getId()) ? o.getEmployeeId() + " - " + who(o) : ELSEWHERE) + "."));
        });
        String before = e.getWorkEmail();
        if (sameText(lower(before), lower(v.isEmpty() ? null : v))) return detail(e);
        e.setWorkEmail(v.isEmpty() ? null : v);
        e.setWorkEmailNormalized(n);
        audit.record("WORK_EMAIL_SET", "Employee", id, e.getEmployeeId(), e.getFullName() + ": work e-mail "
                + (before == null ? "set to " + v : v.isEmpty() ? "removed (was " + before + ")" : "changed from " + before + " to " + v));
        return detail(e);
    }

    /** Keep the current Employee ID as the real one (stops the "set their Employee ID" reminder). */
    @Transactional
    public EmployeeDetail confirmEmployeeId(Long id) {
        Employee e = find(id);
        if (e.isSystemEmployeeId()) {
            e.setSystemEmployeeId(false);
            audit.record("EMPLOYEE_ID_CONFIRMED", "Employee", id, e.getEmployeeId(), e.getFullName() + ": kept " + e.getEmployeeId() + " as the Employee ID");
        }
        return detail(e);
    }

    // ================================================================== contract renewals

    /** Renew a contract: sets the new contract end date. Returns a note when the new date runs past the PO. */
    @Transactional
    public String renewContract(Long id, LocalDate newEnd) {
        Employee e = find(id);
        if (e.getStatus() != EmployeeStatus.HIRED)
            throw ApiException.rule("Not renewable.", Map.of("employee", e.getEmployeeId() + " is " + e.getStatus().name().toLowerCase()
                    + (e.getLastWorkingDay() != null ? " (last working day " + e.getLastWorkingDay() + ")" : "") + "."));
        if (newEnd == null) throw ApiException.rule("New contract end date is required.");
        if (!newEnd.isAfter(clock.today()))
            throw ApiException.rule("Invalid contract end date.", Map.of("newEndDate", "The new contract end date must be in the future."));
        LocalDate old = e.getContractEndDate();
        if (old != null && !newEnd.isAfter(old))
            throw ApiException.rule("Invalid contract end date.", Map.of("newEndDate", "The new end date must be after the current one (" + old + ")."));
        e.setContractEndDate(newEnd);
        audit.record("CONTRACT_RENEWED", "Employee", id, e.getEmployeeId(),
                e.getFullName() + ": contract end " + (old == null ? "(not set)" : old) + " → " + newEnd);
        PoAssignment active = assignments.findFirstByEmployeeIdAndActiveTrue(id).orElse(null);
        if (active != null) {
            PurchaseOrder po = active.getLineItem().getPurchaseOrder();
            if (po.getEndDate() != null && newEnd.isAfter(po.getEndDate()))
                return "Renewed to " + newEnd + ", but PO " + po.getPoNumber() + " ends " + po.getEndDate()
                        + ": extend the PO or move them to another PO before then.";
        }
        return "Renewed to " + newEnd + ".";
    }

    /**
     * Contract not renewed: sets the last working day (the normal resignation flow) with reason "Contract not renewed".
     * keepPosition = true keeps the PO slot as an open vacancy for a replacement; false closes it (slot released).
     */
    @Transactional
    public LifecycleChange endContract(Long id, LocalDate lastWorkingDay, boolean keepPosition) { return endContract(id, lastWorkingDay, keepPosition, null); }

    /** Contract not renewed: their status becomes Contract ending / ended (counted with the resigned). reason: own text, else "Contract not renewed". */
    @Transactional
    public LifecycleChange endContract(Long id, LocalDate lastWorkingDay, boolean keepPosition, String reason) {
        Employee e = find(id);
        if (lastWorkingDay == null) throw ApiException.rule("Last working day is required.");
        if (!Normalizer.isBlank(reason)) e.setResignationReason(reason.trim());
        else if (Normalizer.isBlank(e.getResignationReason()) || e.getStatus() == EmployeeStatus.HIRED) e.setResignationReason("Contract not renewed");
        e.setExitType(Employee.CONTRACT_END);
        return setLastWorkingDay(id, new LastWorkingDayRequest(lastWorkingDay, keepPosition));
    }

    /** Move an employee to another PO line item; the previous allocation goes to PO history. */
    @Transactional
    public EmployeeDetail transfer(Long id, TransferRequest req) {
        Employee e = find(id);
        if (e.getStatus() == EmployeeStatus.RESIGNED) throw ApiException.rule("Resigned employees cannot be transferred.");
        PoAssignment current = assignments.findFirstByEmployeeIdAndActiveTrue(id).orElse(null);
        VacantPosition vacancy = null;
        PoLineItem target;
        java.math.BigDecimal rate;
        if (req.vacancyId() != null) {
            vacancy = vacancies.findById(req.vacancyId()).orElseThrow(() -> ApiException.rule("Vacancy not found.",
                    Map.of("lineItemId", "Selected vacant position does not exist.")));
            if (vacancy.getStatus() == VacancyStatus.ON_HOLD)
                throw ApiException.rule("This position is on hold.", Map.of("lineItemId", "Vacancy " + vacancy.getCode() + " is on hold: resume it first (Vacancies page)."));
            if (vacancy.getStatus() != VacancyStatus.OPEN)
                throw ApiException.rule("Vacancy is no longer open.", Map.of("lineItemId", "This vacant position is " + vacancy.getStatus().name().toLowerCase() + "."));
            if (!vacancy.hasPo())
                throw ApiException.rule("This position has no PO yet.", Map.of("lineItemId", "Assign a PO line to vacancy " + vacancy.getCode() + " first."));
            target = vacancy.getLineItem();
            rate = vacancy.getMonthlyRate();
        } else if (req.lineItemId() != null) {
            target = poService.findLineItem(req.lineItemId());
            if (PurchaseOrderService.available(target, poService.slotUsage()) <= 0)
                throw ApiException.rule("Target line item is full.", Map.of("lineItemId",
                        "No free slot on this line item. Pick an open vacancy or another line."));
            rate = target.getMonthlyRate();
        } else {
            throw ApiException.rule("Choose where to re-allocate.", Map.of("lineItemId", "Pick the PO line item or vacancy to move to."));
        }
        if (current != null && current.getLineItem().getId().equals(target.getId()))
            throw ApiException.rule("Already on this line item.", Map.of("lineItemId", "Employee is already assigned to this line item."));
        PurchaseOrder to = target.getPurchaseOrder();
        if (to.getStatus() != PoStatus.ACTIVE)
            throw ApiException.rule("Target PO is closed.", Map.of("lineItemId", "Target PO is closed."));
        if (current != null) {
            if (!req.effectiveDate().isAfter(current.getStartDate()))
                throw ApiException.rule("Invalid re-allocation date.", Map.of("effectiveDate", "Must be after the current PO start (" + current.getStartDate() + ")."));
        } else if (req.effectiveDate().isBefore(e.getHireDate())) {
            throw ApiException.rule("Invalid start date.", Map.of("effectiveDate", "Can't be before the hire date (" + e.getHireDate() + ")."));
        }
        if (req.effectiveDate().isAfter(to.getEndDate()))
            throw ApiException.rule("Start date outside PO period.", Map.of("effectiveDate",
                    "PO " + to.getPoNumber() + " ends on " + to.getEndDate() + "."));
        if (e.getLastWorkingDay() != null && req.effectiveDate().isAfter(e.getLastWorkingDay()))
            throw ApiException.rule("Start date after last working day.", Map.of("effectiveDate",
                    "The last working day is " + e.getLastWorkingDay() + "."));
        // the current line ends the day before; any other PO line still running then would overlap the new one
        refuseOverlap(e, current == null ? null : current.getId(), req.effectiveDate(), LocalDate.MAX);

        VacantPosition backfill = null;
        String fromProject = null;
        LocalDate uncoveredFrom = null;
        if (current != null) {
            LocalDate billed = current.billableUntil(), before = req.effectiveDate().minusDays(1);
            // their PO was over before the new one starts: those days belong to no PO, and stay visible as such
            if (billed != null && billed.isBefore(before) && !billed.isBefore(current.getStartDate())) uncoveredFrom = billed.plusDays(1);
            current.close(uncoveredFrom != null ? billed : before, "TRANSFERRED");
            fromProject = current.effectiveProject().getName();
            if (Boolean.TRUE.equals(req.backfillOldPosition())) {
                backfill = new VacantPosition(current.getLineItem(), current.getMonthlyRate(), e.getRole(), e, req.effectiveDate());
                backfill.setPositionBudget(e.getPositionBudget());
                backfill.setProject(current.getProject());
                backfill.setNotes("Backfill after re-allocation of " + e.getEmployeeId() + " " + e.getFullName());
                vacancies.save(backfill);
            }
        }
        java.math.BigDecimal budgetBefore = e.getPositionBudget();
        if (req.positionBudget() != null && com.poms.security.Access.seesBudget()) e.setPositionBudget(req.positionBudget());
        String budgetNote = com.poms.security.Access.seesBudget() && req.positionBudget() != null && (budgetBefore == null || budgetBefore.compareTo(req.positionBudget()) != 0)
                ? "; position budget " + (budgetBefore == null ? "not set" : budgetBefore.toPlainString()) + " → " + req.positionBudget().toPlainString() : "";
        // salary: kept unless a new one is given (only by someone who may see salaries)
        String salaryNote = "";
        if (com.poms.security.Access.seesSalary()) {
            java.math.BigDecimal old = e.getMonthlySalary();
            if (req.newSalary() != null && (old == null || old.compareTo(req.newSalary()) != 0)) {
                e.setMonthlySalary(req.newSalary());
                salaryNote = "; salary " + (old == null ? "not set" : old.toPlainString()) + " → " + req.newSalary().toPlainString() + " from " + req.effectiveDate();
            } else salaryNote = "; salary unchanged";
        }
        // title: kept, or the new position's (asked in the re-allocation); a backfill above keeps the old title
        String titleNote = "";
        if (!Normalizer.isBlank(req.newRole()) && !req.newRole().trim().equals(e.getRole())) {
            titleNote = "; title " + e.getRole() + " → " + req.newRole().trim();
            e.setRole(req.newRole().trim());
        }
        PoAssignment moved = new PoAssignment(e, target, req.effectiveDate(), rate);
        Project chosen = req.projectId() != null
                ? projects.findById(req.projectId()).orElseThrow(() -> ApiException.rule("Project not found.", Map.of("projectId", "Project not found.")))
                : vacancy != null ? vacancy.getProject() : null;
        // a project picked must be the new PO's client's; the old position's project of another client stays behind
        if (req.projectId() != null) ClientService.requireSameClient(chosen, to, "projectId");
        if (chosen != null && !ClientService.sameClient(chosen, to)) chosen = null;
        if (chosen != null && !chosen.getId().equals(to.getProject().getId())) moved.setProject(chosen);
        assignments.save(moved);
        if (vacancy != null) vacancy.fill(e, req.effectiveDate());
        if (uncoveredFrom != null) {
            VacantPosition seat = vacancy;
            if (seat == null) {
                seat = new VacantPosition(target, rate, e.getRole() != null ? e.getRole() : target.getDescription(), null, uncoveredFrom);
                seat.setProject(moved.effectiveProject());
                seat.setTeam(e.getTeam());
                seat.setPositionBudget(e.getPositionBudget());
                seat.holdFor(e, req.effectiveDate());
            }
            seat.keepWaiting(uncoveredFrom, current.getMonthlyRate());
            vacancies.save(seat);
        }
        assignments.flush();

        String toProject = moved.effectiveProject().getName();
        String projectNote = fromProject == null ? "" : fromProject.equals(toProject)
                ? " (same project: " + toProject + ")" : " (project " + fromProject + " → " + toProject + ")";
        String reason = Normalizer.isBlank(req.reason()) ? "" : "; reason: " + req.reason().trim();
        audit.record("EMPLOYEE_TRANSFERRED", "Employee", id, e.getEmployeeId(), "→ " + to.getPoNumber()
                + " / line " + target.getLineNumber() + " from " + req.effectiveDate() + projectNote
                + (vacancy != null ? ", fills vacancy " + vacancy.getCode() : "") + titleNote + budgetNote + salaryNote + reason);
        audit.record("EMPLOYEE_ASSIGNED", "PurchaseOrder", to.getId(), to.getPoNumber() + " / line " + target.getLineNumber(),
                e.getEmployeeId() + " " + e.getFullName() + " re-allocated in from " + req.effectiveDate());
        if (current != null) {
            PurchaseOrder from = current.getLineItem().getPurchaseOrder();
            audit.record("EMPLOYEE_RELEASED", "PurchaseOrder", from.getId(), from.getPoNumber() + " / line " + current.getLineItem().getLineNumber(),
                    e.getEmployeeId() + " " + e.getFullName() + " re-allocated out after " + current.getEndDate()
                            + (backfill != null ? "; backfill vacancy " + backfill.getCode() + " opened" : ""));
        }
        return detail(e);
    }

    // ================================================================== vacancies

    @Transactional(readOnly = true)
    public List<VacancyDto> listVacancies(String status) {
        return vacancies.findAllWithDetails().stream()
                .filter(v -> status == null || status.isBlank() || v.getStatus().name().equalsIgnoreCase(status))
                .map(v -> DtoMapper.vacancy(v, clock.today())).toList();
    }

    @Transactional
    /** Cancels an open vacancy; the reason is required and kept on it (and in the history). */
    public VacancyDto cancelVacancy(Long id, String reason) {
        VacantPosition v = vacancies.findById(id).orElseThrow(() -> ApiException.notFound("Vacancy " + id + " not found."));
        if (!v.getStatus().isLive()) throw ApiException.rule("Only open or on-hold vacancies can be cancelled.");
        String why = reason == null ? "" : reason.trim();
        if (why.isEmpty()) throw ApiException.rule("Reason needed.", Map.of("reason", "Give the reason for cancelling."));
        if (why.length() > 500) why = why.substring(0, 500);
        v.cancel(why, currentUser(), clock.today());
        if (v.getVacatedBy() != null) v.getVacatedBy().setReplacementRequested(false);
        recordOnVacancy(v, "VACANCY_CANCELLED", "Reason: " + why);
        if (v.getVacatedBy() != null)
            audit.record("VACANCY_CANCELLED", "Employee", v.getVacatedBy().getId(), v.getVacatedBy().getEmployeeId(),
                    "Replacement vacancy " + v.getCode() + " cancelled. Reason: " + why);
        return DtoMapper.vacancy(v, clock.today());
    }

    /** Deletes a position that is open or on hold for good. What it was stays in the history of its PO (or project) and of the person it replaced. */
    @Transactional
    public void deleteVacancy(Long id) {
        VacantPosition v = vacancies.findById(id).orElseThrow(() -> ApiException.notFound("Vacancy " + id + " not found."));
        if (!v.getStatus().isLive()) throw ApiException.rule("Only open or on-hold positions can be deleted.");
        Employee leaver = v.getVacatedBy();
        recordOnVacancy(v, "VACANCY_DELETED", v.getRole() + ", vacancy " + v.getCode() + " deleted"
                + (leaver == null ? "" : " (it was replacing " + tag(leaver) + ")"));
        if (leaver != null) {
            leaver.setReplacementRequested(false);
            audit.record("VACANCY_DELETED", "Employee", leaver.getId(), leaver.getEmployeeId(), "Replacement vacancy " + v.getCode() + " deleted.");
        }
        vacancies.delete(v);
    }

    /** Puts an open vacancy on hold: it keeps its place on the line but can't be filled until resumed. */
    @Transactional
    public VacancyDto holdVacancy(Long id, String reason) {
        VacantPosition v = vacancies.findById(id).orElseThrow(() -> ApiException.notFound("Vacancy " + id + " not found."));
        if (v.getStatus() != VacancyStatus.OPEN) throw ApiException.rule("Only an open vacancy can be put on hold.");
        String why = reason == null || reason.isBlank() ? null : reason.trim();
        if (why != null && why.length() > 500) why = why.substring(0, 500);
        v.hold(clock.today(), why, currentUser());
        String text = "On hold from " + clock.today() + (why == null ? "" : ". Reason: " + why);
        recordOnVacancy(v, "VACANCY_ON_HOLD", text);
        if (v.getVacatedBy() != null)
            audit.record("VACANCY_ON_HOLD", "Employee", v.getVacatedBy().getId(), v.getVacatedBy().getEmployeeId(), "Replacement vacancy " + v.getCode() + ": " + text);
        return DtoMapper.vacancy(v, clock.today());
    }

    /** Sets (or clears) the team a vacant position belongs to. */
    @Transactional
    public VacancyDto setVacancyTeam(Long id, String team) {
        VacantPosition v = vacancies.findById(id).orElseThrow(() -> ApiException.notFound("Vacancy " + id + " not found."));
        String before = v.getTeam();
        if (!com.poms.security.Access.can(Permission.TEAMS)) throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You may not set teams.", Map.of("team", "Ask an administrator for \"Teams\"."));
        v.setTeam(team);
        if (!Objects.equals(before, v.getTeam()))
            recordOnVacancy(v, "VACANCY_TEAM_CHANGED", "Team " + (before == null ? "not set" : before) + " → " + (v.getTeam() == null ? "not set" : v.getTeam()));
        return DtoMapper.vacancy(v, clock.today());
    }

    /** Changes the details of an open or on-hold position; each change goes into its history. */
    @Transactional
    public VacancyDto updateVacancyDetails(Long id, com.poms.web.dto.EmployeeDtos.VacancyDetailsRequest req) {
        VacantPosition v = vacancies.findById(id).orElseThrow(() -> ApiException.notFound("Vacancy " + id + " not found."));
        if (!v.getStatus().isLive())
            throw ApiException.rule("Only an open or on-hold position can be edited; this one is " + v.getStatus().name().toLowerCase().replace('_', ' ') + ".");
        List<String> changes = new ArrayList<>();
        String role = req.role().trim();
        if (!role.equals(v.getRole())) { changes.add("title " + v.getRole() + " → " + role); v.setRole(role); }
        String team = req.team() == null || req.team().isBlank() ? null : req.team().trim();
        if (!Objects.equals(team, v.getTeam())) {
            if (!com.poms.security.Access.can(Permission.TEAMS))
                throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You may not set teams.", Map.of("team", "Ask an administrator for \"Teams\"."));
            changes.add("team " + (v.getTeam() == null ? "not set" : v.getTeam()) + " → " + (team == null ? "not set" : team));
            v.setTeam(team);
        }
        if (req.seniority() != null && !req.seniority().trim().equals(Objects.toString(v.level(), ""))) {
            String before = v.level();
            v.setSeniority(req.seniority());
            if (!Objects.equals(before, v.level())) changes.add("seniority " + (before == null ? "not set" : before) + " → " + (v.level() == null ? "not set" : v.level()));
        }
        if (req.projectId() != null && (v.getProject() == null || !req.projectId().equals(v.getProject().getId()))) {
            Project p = projects.findById(req.projectId())
                    .orElseThrow(() -> ApiException.rule("Unknown project.", Map.of("projectId", "Project not found.")));
            if (v.hasPo()) ClientService.requireSameClient(p, v.getLineItem().getPurchaseOrder(), "projectId");
            changes.add("project " + (v.getProject() == null ? "none" : v.getProject().getName()) + " → " + p.getName());
            v.setProject(p);
        }
        if (req.availableFrom() != null && !req.availableFrom().equals(v.getAvailableFrom())) {
            changes.add("available from " + v.getAvailableFrom() + " → " + req.availableFrom());
            v.setAvailableFrom(req.availableFrom());
        }
        // someone who can't see position budgets gets it blank in the form: keep the stored one
        if (com.poms.security.Access.seesBudget()) {
            String budget = changeBudget(v, req.positionBudget());
            if (budget != null) changes.add(budget);
        }
        String notes = req.notes() == null || req.notes().isBlank() ? null : req.notes().trim();
        if (!Objects.equals(notes, v.getNotes())) { changes.add("notes updated"); v.setNotes(notes); }
        if (!changes.isEmpty()) recordOnVacancy(v, "VACANCY_UPDATED", String.join("; ", changes));
        return DtoMapper.vacancy(v, clock.today());
    }

    /** Sets only the budget of an open or on-hold position, with or without a PO. Null: back to the leaver's or the line's. */
    @Transactional
    public VacancyDto setVacancyBudget(Long id, java.math.BigDecimal budget) {
        VacantPosition v = vacancies.findById(id).orElseThrow(() -> ApiException.notFound("Vacancy " + id + " not found."));
        if (!com.poms.security.Access.seesBudget())
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You may not set position budgets.", Map.of("positionBudget", "Ask an administrator for \"Position budget\"."));
        if (!v.getStatus().isLive())
            throw ApiException.rule("Only an open or on-hold position can be edited; this one is " + v.getStatus().name().toLowerCase().replace('_', ' ') + ".");
        String change = changeBudget(v, budget);
        if (change != null) recordOnVacancy(v, "VACANCY_UPDATED", change);
        return DtoMapper.vacancy(v, clock.today());
    }

    /** Sets the budget and returns what changed, for the history (null: nothing did). */
    private static String changeBudget(VacantPosition v, java.math.BigDecimal budget) {
        java.math.BigDecimal before = v.getPositionBudget();
        if (Objects.equals(strip(before), strip(budget))) return null;
        v.setPositionBudget(budget);
        java.math.BigDecimal after = v.getPositionBudget();
        if (Objects.equals(strip(before), strip(after))) return null;
        return "position budget " + (before == null ? "not set" : before.toPlainString()) + " → " + (after == null ? "not set" : after.toPlainString());
    }

    private static java.math.BigDecimal strip(java.math.BigDecimal v) { return v == null ? null : v.stripTrailingZeros(); }

    /** Every team name in use (people and positions), for the team pickers and filters. */
    @Transactional(readOnly = true)
    public List<String> teams() {
        java.util.TreeMap<String, String> byKey = new java.util.TreeMap<>(); // case-insensitive: first spelling wins
        java.util.stream.Stream.concat(employees.findAll().stream().map(Employee::getTeam), vacancies.findAll().stream().map(VacantPosition::getTeam))
                .filter(t -> t != null && !t.isBlank()).map(String::trim)
                .forEach(t -> byKey.putIfAbsent(t.toLowerCase(), t));
        return new ArrayList<>(byKey.values());
    }

    /** Takes a vacancy off hold: open again, and the days it was held are added to its total. */
    @Transactional
    public VacancyDto resumeVacancy(Long id) {
        VacantPosition v = vacancies.findById(id).orElseThrow(() -> ApiException.notFound("Vacancy " + id + " not found."));
        if (v.getStatus() != VacancyStatus.ON_HOLD) throw ApiException.rule("This vacancy isn't on hold.");
        LocalDate since = v.getHoldSince();
        v.resume(clock.today());
        long days = since == null ? 0 : Math.max(0, java.time.temporal.ChronoUnit.DAYS.between(since, clock.today()));
        String text = "Open again from " + clock.today() + " after " + days + " day(s) on hold (" + v.heldDaysUntil(clock.today()) + " day(s) on hold in all)";
        recordOnVacancy(v, "VACANCY_RESUMED", text);
        if (v.getVacatedBy() != null)
            audit.record("VACANCY_RESUMED", "Employee", v.getVacatedBy().getId(), v.getVacatedBy().getEmployeeId(), "Replacement vacancy " + v.getCode() + ": " + text);
        return DtoMapper.vacancy(v, clock.today());
    }

    /** An entry in the history of the vacancy's PO (or its project while it has no PO). */
    private void recordOnVacancy(VacantPosition v, String action, String text) {
        if (v.hasPo())
            audit.record(action, "PurchaseOrder", v.getLineItem().getPurchaseOrder().getId(), "vacancy " + v.getCode(),
                    v.getLineItem().getPurchaseOrder().getPoNumber() + " / line " + v.getLineItem().getLineNumber() + ": " + text);
        else
            audit.record(action, "Project", v.getProject() == null ? null : v.getProject().getId(), "vacancy " + v.getCode(),
                    (v.getProject() == null ? "" : v.getProject().getName() + " / ") + v.getRole() + " (no PO): " + text);
    }

    private static String currentUser() {
        var a = org.springframework.security.core.context.SecurityContextHolder.getContext().getAuthentication();
        return a == null ? null : a.getName();
    }

    /**
     * Set who a vacancy replaces and who filled it, e.g. a vacancy opened without its leaver, or someone hired without
     * filling it. Filling it closes it (FILLED) and links the two people in their replacement history; clearing who
     * filled it re-opens it. One replacement vacancy per leaver and one per person filling it; no loops.
     */
    @Transactional
    public VacancyDto editVacancyLinks(Long id, VacancyLinksRequest req) {
        VacantPosition v = vacancies.findById(id).orElseThrow(() -> ApiException.notFound("Vacancy " + id + " not found."));
        if (v.getStatus() == VacancyStatus.CANCELLED) throw ApiException.rule("A cancelled vacancy can't be changed.");
        Employee leaver = req.vacatedByEmployeeId() == null ? null : find(req.vacatedByEmployeeId());
        Employee filler = req.filledByEmployeeId() == null ? null : find(req.filledByEmployeeId());
        Employee oldLeaver = v.getVacatedBy(), oldFiller = v.getFilledBy();
        boolean leaverChanged = !Objects.equals(oldLeaver == null ? null : oldLeaver.getId(), leaver == null ? null : leaver.getId());
        boolean fillerChanged = !Objects.equals(oldFiller == null ? null : oldFiller.getId(), filler == null ? null : filler.getId());
        if (!leaverChanged && !fillerChanged) throw ApiException.rule("Nothing changed.");
        if (leaver != null && filler != null && leaver.getId().equals(filler.getId()))
            throw ApiException.rule("Same person.", Map.of("filledByEmployeeId", "Someone can't replace themselves."));
        if (leaver != null && leaverChanged) {
            VacantPosition other = vacancies.findByVacatedById(leaver.getId()).stream()
                    .filter(x -> !x.getId().equals(v.getId()) && x.getStatus() != VacancyStatus.CANCELLED).findFirst().orElse(null);
            if (other != null)
                throw ApiException.conflict("Already has a replacement vacancy.", Map.of("vacatedByEmployeeId", who(leaver) + " already has replacement vacancy "
                        + other.getCode() + " (" + other.getStatus().name().toLowerCase() + (other.getFilledBy() != null ? ", filled by " + who(other.getFilledBy()) : "") + ")."));
        }
        if (filler != null && fillerChanged) {
            VacantPosition other = vacancies.findByFilledById(filler.getId()).stream()
                    .filter(x -> !x.getId().equals(v.getId()) && x.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
            if (other != null)
                throw ApiException.conflict("Already fills a vacancy.", Map.of("filledByEmployeeId", who(filler) + " already fills vacancy " + other.getCode()
                        + (other.getVacatedBy() != null ? " (replacing " + who(other.getVacatedBy()) + ")" : "") + "."));
        }
        // no loops: the leaver can't be someone who (directly or further on) replaced the person filling it
        if (leaver != null && filler != null) {
            Set<Long> seen = new HashSet<>();
            for (Employee cur = filler; cur != null && seen.add(cur.getId()); ) {
                Long curId = cur.getId();
                VacantPosition next = vacancies.findByVacatedById(curId).stream()
                        .filter(x -> !x.getId().equals(v.getId()) && x.getStatus() == VacancyStatus.FILLED && x.getFilledBy() != null).findFirst().orElse(null);
                cur = next == null ? null : next.getFilledBy();
                if (cur != null && cur.getId().equals(leaver.getId()))
                    throw ApiException.rule("That would be a loop.", Map.of("vacatedByEmployeeId", who(leaver) + " came after " + who(filler) + " in the replacement history."));
            }
        }
        List<String> changes = new ArrayList<>();
        if (leaverChanged) {
            v.setVacatedBy(leaver);
            if (leaver != null) leaver.setReplacementRequested(true);
            if (oldLeaver != null && vacancies.findByVacatedById(oldLeaver.getId()).stream()
                    .noneMatch(x -> !x.getId().equals(v.getId()) && x.getStatus() != VacancyStatus.CANCELLED))
                oldLeaver.setReplacementRequested(null);
            changes.add("replacing " + (oldLeaver == null ? "nobody" : tag(oldLeaver)) + " → " + (leaver == null ? "nobody" : tag(leaver)));
        }
        if (fillerChanged) {
            if (filler == null) v.reopen();
            else {
                PoAssignment mine = assignments.findFirstByEmployeeIdAndActiveTrue(filler.getId()).orElse(null);
                v.fill(filler, mine != null ? mine.getStartDate() : filler.getHireDate());
            }
            changes.add("filled by " + (oldFiller == null ? "nobody" : tag(oldFiller)) + " → " + (filler == null ? "nobody (open again)" : tag(filler)));
        }
        String text = String.join("; ", changes);
        recordOnVacancy(v, "VACANCY_LINKS_CHANGED", text);
        Set<Employee> people = new LinkedHashSet<>();
        for (Employee x : new Employee[]{oldLeaver, leaver, oldFiller, filler}) if (x != null) people.add(x);
        for (Employee x : people) audit.record("VACANCY_LINKS_CHANGED", "Employee", x.getId(), x.getEmployeeId(), "Vacancy " + v.getCode() + ": " + text);
        return DtoMapper.vacancy(v, clock.today());
    }

    private static String tag(Employee e) { return e.getEmployeeId() + " " + e.getFullName(); }

    // ================================================================== one position, one person

    /** A held vacancy can't be filled: it has to be resumed first. */
    private VacantPosition notHeld(VacantPosition v) {
        if (v.getStatus() == VacancyStatus.ON_HOLD)
            throw ApiException.rule("This position is on hold.", Map.of("replacesEmployeeId", "Vacancy " + v.getCode() + " is on hold: resume it first (Vacancies page)."));
        return v;
    }

    /** Open (or on hold) vacancies on a PO line. */
    // on hold still holds its slot
    private List<VacantPosition> openOnLine(PoLineItem li) {
        return vacancies.findByLineItemId(li.getId()).stream().filter(v -> v.getStatus().isLive()).toList();
    }

    private void checkDuplicateVacancy(PoLineItem li, Boolean allowed) { poService.checkDuplicateVacancy(li, allowed); }

    /** "Sarah (EMP-1001, Resigning, last day 2026-12-31) and open vacancy POS-0004", or null when nobody holds the line. */
    private String lineHolders(PoLineItem li) {
        List<String> parts = new ArrayList<>();
        for (PoAssignment a : assignments.findByLineItemIdAndActiveTrue(li.getId())) {
            Employee x = a.getEmployee();
            parts.add(x.getFullName() + " (" + x.getEmployeeId() + ", " + x.getStatus().name().charAt(0) + x.getStatus().name().substring(1).toLowerCase()
                    + (x.getLastWorkingDay() != null ? ", last day " + x.getLastWorkingDay() : "") + ")");
        }
        for (VacantPosition v : openOnLine(li)) parts.add("open vacancy " + v.getCode());
        return parts.isEmpty() ? null : String.join(", ", parts);
    }

    /**
     * The new hire replaces {@code leaverId} on line {@code li}: returns the leaver's open replacement vacancy, opening
     * it when needed (and recording their last working day if they aren't resigning yet). The new hire may join before
     * the leaver's last day - an overlap on the same line is allowed.
     */
    private VacantPosition replacementVacancy(PoLineItem li, Long leaverId, LocalDate leaverLwd) {
        Employee leaver = find(leaverId);
        PoAssignment a = assignments.findFirstByEmployeeIdAndActiveTrue(leaverId).orElse(null);
        String where = "PO " + li.getPurchaseOrder().getPoNumber() + " line " + li.getLineNumber();
        VacantPosition filled = vacancies.findByVacatedById(leaverId).stream().filter(v -> v.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
        if (filled != null)
            throw ApiException.conflict("Already replaced.", Map.of("replacesEmployeeId", leaver.getEmployeeId() + " " + leaver.getFullName()
                    + " was already replaced by " + who(filled.getFilledBy()) + " (vacancy " + filled.getCode() + "). Choose \"additional person\" if the line really needs one more."));
        // their open replacement vacancy on this line: the new hire takes it (it closes)
        VacantPosition open = vacancies.findLiveByVacatedById(leaverId).stream()
                .filter(v -> v.hasPo() && v.getLineItem().getId().equals(li.getId())).findFirst().orElse(null);
        if (open != null) return notHeld(open);
        // not on this line (another line, or already gone): the new hire takes a slot here and the link is recorded
        // after saving them (their open vacancy elsewhere is closed then)
        if (a == null || !a.getLineItem().getId().equals(li.getId())) return null;
        if (leaver.getStatus() == EmployeeStatus.HIRED) {
            if (leaverLwd == null)
                throw ApiException.rule("Last working day needed.", Map.of("replacedLastWorkingDay",
                        "Enter " + leaver.getFullName() + "'s last working day to record the resignation."));
            setLastWorkingDay(leaverId, new LastWorkingDayRequest(leaverLwd, true, true));
            return vacancies.findByVacatedByIdAndStatus(leaverId, VacancyStatus.OPEN).stream().findFirst()
                    .orElseThrow(() -> ApiException.rule("Could not open the replacement vacancy for " + leaver.getEmployeeId() + "."));
        }
        // resigning, but no replacement was planned: hiring one now means a replacement is needed after all
        leaver.setReplacementRequested(true);
        LocalDate from = leaver.getLastWorkingDay() != null ? leaver.getLastWorkingDay().plusDays(1) : clock.today();
        VacantPosition v = vacancies.save(new VacantPosition(li, a.getMonthlyRate(), leaver.getRole(), leaver, from));
        v.setProject(a.getProject());
        audit.record("VACANCY_CREATED", "PurchaseOrder", li.getPurchaseOrder().getId(), where.substring(3).replace(" line ", " / line "),
                "vacancy " + v.getCode() + " to replace " + leaver.getEmployeeId() + ", available from " + from);
        return v;
    }

    // ================================================================== helpers

    private Employee find(Long id) {
        return employees.findById(id).orElseThrow(() -> ApiException.notFound("Employee " + id + " not found."));
    }

    private EmployeeDetail detail(Employee e) {
        List<PoAssignment> list = assignments.findByEmployeeIdOrderByStartDateDesc(e.getId());
        List<VacantPosition> all = vacancies.findAllWithDetails();
        List<VacantPosition> created = all.stream()
                .filter(v -> v.getVacatedBy() != null && v.getVacatedBy().getId().equals(e.getId())).toList();
        return DtoMapper.detail(e, list, created, clock.today(), replacementChain(e, all), waitingForPo.of(all, e, list));
    }

    // ================================================================== replacements (who replaced whom)
    // A replacement is a filled replacement vacancy: vacatedBy = the person who left, filledBy = the one replacing them.

    /**
     * Everyone linked to this person by replacements, oldest first: who they replaced (and who that person replaced),
     * then who replaced them (and so on). Empty when they are not part of one.
     */
    private List<ReplacementStep> replacementChain(Employee e, List<VacantPosition> all) {
        Map<Long, VacantPosition> byFiller = new HashMap<>(), byLeaver = new HashMap<>();
        for (VacantPosition v : all) {
            if (v.getStatus() != VacancyStatus.FILLED || v.getVacatedBy() == null || v.getFilledBy() == null) continue;
            byFiller.putIfAbsent(v.getFilledBy().getId(), v);
            byLeaver.putIfAbsent(v.getVacatedBy().getId(), v);
        }
        if (!byFiller.containsKey(e.getId()) && !byLeaver.containsKey(e.getId())) return List.of();
        LinkedList<Employee> people = new LinkedList<>(List.of(e));
        Set<Long> seen = new HashSet<>(Set.of(e.getId()));
        for (VacantPosition v = byFiller.get(e.getId()); v != null && seen.add(v.getVacatedBy().getId()) && people.size() < 30; v = byFiller.get(v.getVacatedBy().getId()))
            people.addFirst(v.getVacatedBy());
        for (VacantPosition v = byLeaver.get(e.getId()); v != null && seen.add(v.getFilledBy().getId()) && people.size() < 30; v = byLeaver.get(v.getFilledBy().getId()))
            people.addLast(v.getFilledBy());
        people.removeIf(x -> !visibility.seesEmployee(x.getId()));   // now at a client the user can't see
        LocalDate today = clock.today();
        List<ReplacementStep> out = new ArrayList<>();
        for (int i = 0; i < people.size(); i++) {
            Employee x = people.get(i);
            VacantPosition v = i == 0 ? null : byFiller.get(x.getId());
            out.add(new ReplacementStep(x.getId(), x.getEmployeeId(), x.getFullName(), x.getRole(), x.isDropped() ? "DROPPED" : x.displayStatus(today), x.getLastWorkingDay(),
                    v == null ? null : v.getId(), v == null ? null : v.getFilledAt(), x.getId().equals(e.getId())));
        }
        return out;
    }

    /**
     * People a hire can be recorded as replacing: those working on the given line now, and anyone leaving or gone in the
     * last year who hasn't been replaced yet. {@code forEmployeeId} (an existing hire) is left out.
     */
    @Transactional(readOnly = true)
    public List<ReplacementCandidate> replacementCandidates(Long lineItemId, Long forEmployeeId) {
        LocalDate today = clock.today();
        Set<Long> replaced = new HashSet<>();
        Map<Long, Long> openVacancy = new HashMap<>();
        for (VacantPosition v : vacancies.findAllWithDetails()) {
            if (v.getVacatedBy() == null) continue;
            if (v.getStatus() == VacancyStatus.FILLED) replaced.add(v.getVacatedBy().getId());
            else if (v.getStatus().isLive()) openVacancy.putIfAbsent(v.getVacatedBy().getId(), v.getId());
        }
        Map<Long, PoAssignment> latest = new HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails())
            latest.merge(a.getEmployee().getId(), a, EmployeeService::later);
        List<ReplacementCandidate> out = new ArrayList<>();
        for (Employee x : employees.findAll()) {
            if (x.getId().equals(forEmployeeId) || replaced.contains(x.getId())) continue;
            PoAssignment a = latest.get(x.getId());
            if (a == null) continue;   // never on a PO line: no position to replace
            boolean onLine = a.isActive() && lineItemId != null && a.getLineItem().getId().equals(lineItemId);
            boolean leaving = x.getStatus() == EmployeeStatus.RESIGNING || openVacancy.containsKey(x.getId())
                    || (x.getStatus() == EmployeeStatus.RESIGNED && x.getLastWorkingDay() != null && !x.getLastWorkingDay().isBefore(today.minusYears(1)));
            if (!onLine && !leaving) continue;
            PoLineItem li = a.getLineItem();
            out.add(new ReplacementCandidate(x.getId(), x.getEmployeeId(), x.getFullName(), x.getRole(), x.displayStatus(today),
                    x.getLastWorkingDay(), a.effectiveProject().getName(), li.getPurchaseOrder().getPoNumber(), li.getLineNumber(),
                    openVacancy.get(x.getId()), onLine, x.getSeniority()));
        }
        out.sort(Comparator.comparing((ReplacementCandidate c) -> !c.onThisLine())
                .thenComparing(c -> c.openVacancyId() == null)
                .thenComparing(ReplacementCandidate::fullName, String.CASE_INSENSITIVE_ORDER));
        return out;
    }

    private static PoAssignment later(PoAssignment x, PoAssignment y) {
        if (x.isActive() != y.isActive()) return x.isActive() ? x : y;
        return y.getStartDate().isAfter(x.getStartDate()) ? y : x;
    }

    /**
     * Record (or change, or with a null leaver remove) who this person replaces. The leaver's open replacement
     * vacancy is closed (filled by this person); if they have none, one is recorded as filled on their last line.
     * Removing the link re-opens that vacancy (the leaver still needs a replacement then).
     */
    @Transactional
    public EmployeeDetail setReplaces(Long id, ReplacesRequest req) {
        Employee e = find(id);
        VacantPosition current = vacancies.findByFilledById(id).stream()
                .filter(v -> v.getStatus() == VacancyStatus.FILLED && v.getVacatedBy() != null).findFirst().orElse(null);
        if (current != null && req.leaverId() != null && current.getVacatedBy().getId().equals(req.leaverId()))
            throw ApiException.rule("Already recorded.", Map.of("leaverId", e.getFullName() + " is already recorded as replacing " + who(current.getVacatedBy()) + "."));
        if (current != null) {
            Employee old = current.getVacatedBy();
            current.reopen();
            audit.record("REPLACEMENT_REMOVED", "Employee", e.getId(), e.getEmployeeId(), "No longer recorded as replacing " + who(old)
                    + "; vacancy " + current.getCode() + " is open again");
            audit.record("REPLACEMENT_REMOVED", "Employee", old.getId(), old.getEmployeeId(), who(e) + " is no longer recorded as their replacement; vacancy "
                    + current.getCode() + " is open again");
        } else if (req.leaverId() == null) {
            throw ApiException.rule("Not recorded as replacing anyone.");
        }
        if (req.leaverId() != null) {
            PoAssignment mine = assignments.findFirstByEmployeeIdAndActiveTrue(id).orElse(null);
            linkReplacement(e, find(req.leaverId()), req.leaverLastWorkingDay(), mine != null ? mine.getStartDate() : e.getHireDate());
        }
        return detail(e);
    }

    /**
     * From a candidate's profile, for someone who left (or is leaving) without a replacement position: the leaver's
     * exact position - their PO line, monthly rate and title - is opened as a vacancy (or their open one re-used).
     * RESERVE keeps it open, requested for this candidate (shown on both profiles and the Vacancies page). PLACE also
     * starts the candidate on it from {@code startDate}: on the PO line and billed from then, recorded as the replacement.
     */
    @Transactional
    public LifecycleChange requestReplacementPosition(Long id, ReplacementPositionRequest req) {
        if (req.leaverId() == null) return newReplacementPosition(id, req);
        Employee e = find(id);
        Employee leaver = find(req.leaverId());
        boolean place = "PLACE".equals(req.mode());
        if (e.getId().equals(leaver.getId())) throw ApiException.rule("Can't replace themselves.", Map.of("leaverId", "Choose someone else."));
        if (e.getStatus() == EmployeeStatus.RESIGNED) throw ApiException.rule("Has left.", Map.of("leaverId", who(e) + " has resigned: re-hire them first."));
        if (leaver.getStatus() == EmployeeStatus.HIRED)
            throw ApiException.rule("Still working.", Map.of("leaverId", who(leaver) + " is still working: record their resignation first (Resignation panel on their profile)."));
        VacantPosition filled = vacancies.findByVacatedById(leaver.getId()).stream().filter(v -> v.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
        if (filled != null)
            throw ApiException.conflict("Already replaced.", Map.of("leaverId", who(leaver) + " was already replaced by " + who(filled.getFilledBy()) + " (vacancy " + filled.getCode() + ")."));
        if (place) {
            if (!com.poms.security.Access.can(Permission.EMPLOYEES_MOVE))
                throw ApiException.rule("Not allowed.", Map.of("startDate", "Placing someone on a PO line needs the \"Re-allocate employees\" permission."));
            if (req.startDate() == null) throw ApiException.rule("Start date needed.", Map.of("startDate", "Pick the day they start on the position."));
            vacancies.findByFilledById(id).stream().filter(v -> v.getStatus() == VacancyStatus.FILLED && v.getVacatedBy() != null).findFirst().ifPresent(v -> {
                throw ApiException.rule("Already a replacement.", Map.of("leaverId", who(e) + " is already recorded as replacing " + who(v.getVacatedBy()) + "."));
            });
        }
        List<String> messages = new ArrayList<>();
        VacantPosition v = vacancies.findLiveByVacatedById(leaver.getId()).stream().findFirst().orElse(null);
        if (v != null && v.getRequestedFor() != null && !v.getRequestedFor().getId().equals(e.getId()))
            throw ApiException.conflict("Requested for someone else.", Map.of("leaverId", "Vacancy " + v.getCode() + " is already requested for " + who(v.getRequestedFor()) + "."));
        boolean opened = false;
        if (v == null) {
            PoAssignment a = assignments.findByEmployeeIdOrderByStartDateDesc(leaver.getId()).stream().reduce(EmployeeService::later)
                    .orElseThrow(() -> ApiException.rule("No position to replace.", Map.of("leaverId", who(leaver) + " was never on a PO line.")));
            LocalDate from = leaver.getLastWorkingDay() != null ? leaver.getLastWorkingDay().plusDays(1) : clock.today();
            v = new VacantPosition(a.getLineItem(), a.getMonthlyRate(), leaver.getRole(), leaver, from);
            v.setProject(a.getProject());
            v.setPositionBudget(leaver.getPositionBudget());
            v.setTeam(leaver.getTeam());
            v = vacancies.save(v);
            leaver.setReplacementRequested(true);
            opened = true;
        }
        v.setRequestedFor(e);
        if (Normalizer.isBlank(v.getNotes())) v.setNotes("Requested for " + who(e) + " as the replacement of " + who(leaver));
        String where = v.hasPo() ? v.getLineItem().getPurchaseOrder().getPoNumber() + " / line " + v.getLineItem().getLineNumber() : "no PO yet";
        messages.add((opened ? "Vacancy " + v.getCode() + " opened" : "Vacancy " + v.getCode() + " used") + " on " + where + " ("
                + v.getRole() + "), requested for " + who(e) + ".");
        if (opened) audit.record("VACANCY_CREATED", "PurchaseOrder", v.getLineItem().getPurchaseOrder().getId(), where, "vacancy " + v.getCode() + " to replace " + leaver.getEmployeeId()
                + ", requested for " + e.getEmployeeId() + ", available from " + v.getAvailableFrom());
        audit.record("REPLACEMENT_REQUESTED", "Employee", e.getId(), e.getEmployeeId(), "Position of " + who(leaver) + " (" + where + ", vacancy " + v.getCode() + ") requested for them");
        audit.record("REPLACEMENT_REQUESTED", "Employee", leaver.getId(), leaver.getEmployeeId(), "Their position (" + where + ", vacancy " + v.getCode() + ") requested for " + who(e));
        if (place) placeOnPosition(e, v, req.startDate(), who(leaver), where, messages);
        return new LifecycleChange(detail(e), DtoMapper.vacancy(v, clock.today()), messages);
    }

    /**
     * "Request replacement" on the profile of someone resigning or gone: opens a vacancy to replace them, on their
     * PO line and project unless others are chosen (the PO changed). Their title and monthly rate carry over
     * (the new line's rate when the line changes). Available from the day after their last working day.
     */
    @Transactional
    public LifecycleChange openReplacementVacancy(Long id, ReplacementVacancyRequest req) {
        Employee leaver = find(id);
        if (leaver.getStatus() == EmployeeStatus.HIRED)
            throw ApiException.rule("Still working.", Map.of("lineItemId", who(leaver) + " is still working: set their last working day first (Resignation panel)."));
        VacantPosition filled = vacancies.findByVacatedById(id).stream().filter(v -> v.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
        if (filled != null)
            throw ApiException.conflict("Already replaced.", Map.of("lineItemId", who(leaver) + " was already replaced by " + who(filled.getFilledBy()) + " (vacancy " + filled.getCode() + ")."));
        VacantPosition live = vacancies.findLiveByVacatedById(id).stream().findFirst().orElse(null);
        if (live != null)
            throw ApiException.conflict("Already open.", Map.of("lineItemId", "A replacement vacancy (" + live.getCode() + ") is already open for " + who(leaver) + "."));
        PoAssignment a = assignments.findByEmployeeIdOrderByStartDateDesc(id).stream().reduce(EmployeeService::later).orElse(null);
        PoLineItem li;
        java.math.BigDecimal rate;
        if (req.lineItemId() != null && (a == null || !a.getLineItem().getId().equals(req.lineItemId()))) {
            li = poService.findLineItem(req.lineItemId());
            if (PurchaseOrderService.available(li, poService.slotUsage()) <= 0)
                throw ApiException.rule("No free slot on this line item.", Map.of("lineItemId", "PO " + li.getPurchaseOrder().getPoNumber()
                        + " line " + li.getLineNumber() + " is fully allocated. Pick another line."));
            rate = li.getMonthlyRate();
        } else if (a != null) {
            li = a.getLineItem();
            rate = a.getMonthlyRate();
        } else throw ApiException.rule("PO line needed.", Map.of("lineItemId", who(leaver) + " was never on a PO line: choose the PO and line."));
        Project project = req.projectId() != null
                ? projects.findById(req.projectId()).orElseThrow(() -> ApiException.rule("Project not found.", Map.of("projectId", "Project not found.")))
                : li == (a == null ? null : a.getLineItem()) && a.getProject() != null ? a.getProject() : li.getPurchaseOrder().getProject();
        LocalDate from = req.availableFrom() != null ? req.availableFrom()
                : leaver.getLastWorkingDay() != null ? leaver.getLastWorkingDay().plusDays(1) : clock.today();
        ClientService.requireSameClient(project, li.getPurchaseOrder(), "projectId");
        VacantPosition v = new VacantPosition(li, rate, leaver.getRole(), leaver, from);
        v.setProject(project);
        v.setPositionBudget(leaver.getPositionBudget());
        v.setTeam(leaver.getTeam());
        v = vacancies.save(v);
        leaver.setReplacementRequested(true);
        String where = li.getPurchaseOrder().getPoNumber() + " / line " + li.getLineNumber();
        audit.record("VACANCY_CREATED", "PurchaseOrder", li.getPurchaseOrder().getId(), where, "vacancy " + v.getCode() + " to replace " + leaver.getEmployeeId() + ", available from " + from);
        audit.record("REPLACEMENT_REQUESTED", "Employee", leaver.getId(), leaver.getEmployeeId(), "Replacement vacancy " + v.getCode() + " opened on " + where + " (" + project.getName() + ")");
        List<String> messages = new ArrayList<>(List.of("Vacancy " + v.getCode() + " opened on " + where + " (" + project.getName() + ", " + v.getRole()
                + ") to replace " + who(leaver) + ", available from " + from + "."));
        return new LifecycleChange(detail(leaver), DtoMapper.vacancy(v, clock.today()), messages);
    }

    /** Starts {@code e} on the reserved position {@code v} from {@code start}: on its PO line and billed from then. */
    private void placeOnPosition(Employee e, VacantPosition v, LocalDate start, String replacing, String where, List<String> messages) {
        notHeld(v);
        String as = replacing == null ? "" : " as the replacement of " + replacing;
        // onboarded before their PO arrived: that PO-less placeholder position is replaced by this real one
        if (assignments.findFirstByEmployeeIdAndActiveTrue(e.getId()).isEmpty()) {
            String instead = "Placed on " + where + as + " instead";
            for (VacantPosition old : vacancies.findByFilledById(e.getId()))
                if (old.getStatus() == VacancyStatus.FILLED && !old.hasPo() && old.getVacatedBy() == null && !old.getId().equals(v.getId())) {
                    WaitingForPoService.Period waited = WaitingForPoService.period(old, assignments.findByEmployeeIdOrderByStartDateDesc(e.getId()));
                    if (waited != null && waited.from().isBefore(start)) old.keepWaiting(waited.from(), old.getMonthlyRate());
                    old.cancel(instead, AuditService.currentUser(), start);
                    messages.add("Their position without a PO (vacancy " + old.getCode() + ") is closed: " + instead.toLowerCase() + ".");
                }
        }
        vacancies.flush();
        transfer(e.getId(), new TransferRequest(null, v.getId(), null, start, false, null, replacing == null ? "Reserved position" : "Replacing " + replacing, null, null));
        messages.add(who(e) + " placed on " + where + " from " + start + as + ".");
    }

    /**
     * No leaver in the system to pick (their position was closed, or they were never recorded): open a brand-new
     * position for this candidate - or place them on one already reserved for them ({@code vacancyId}).
     */
    private LifecycleChange newReplacementPosition(Long id, ReplacementPositionRequest req) {
        Employee e = find(id);
        boolean place = "PLACE".equals(req.mode());
        if (e.getStatus() == EmployeeStatus.RESIGNED) throw ApiException.rule("Has left.", Map.of("role", who(e) + " has resigned: re-hire them first."));
        if (place) {
            if (!com.poms.security.Access.can(Permission.EMPLOYEES_MOVE))
                throw ApiException.rule("Not allowed.", Map.of("startDate", "Placing someone on a PO line needs the \"Re-allocate employees\" permission."));
            if (req.startDate() == null) throw ApiException.rule("Start date needed.", Map.of("startDate", "Pick the day they start on the position."));
        }
        List<String> messages = new ArrayList<>();
        VacantPosition v;
        String replacing;
        if (req.vacancyId() != null) {
            v = vacancies.findById(req.vacancyId()).orElseThrow(() -> ApiException.rule("Vacancy not found.", Map.of("vacancyId", "That position no longer exists.")));
            if (v.getRequestedFor() != null && !v.getRequestedFor().getId().equals(e.getId()))
                throw ApiException.conflict("Requested for someone else.", Map.of("vacancyId", "Vacancy " + v.getCode() + " is reserved for " + who(v.getRequestedFor()) + "."));
            if (v.getStatus() != VacancyStatus.OPEN && v.getStatus() != VacancyStatus.ON_HOLD)
                throw ApiException.rule("Not open.", Map.of("vacancyId", "Vacancy " + v.getCode() + " is " + v.getStatus().name().toLowerCase() + "."));
            replacing = v.getVacatedBy() != null ? who(v.getVacatedBy()) : null;
        } else {
            if (!com.poms.security.Access.can(Permission.POSITIONS))
                throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You may not open positions.",
                        Map.of("role", "Opening a new position needs the \"Open & manage positions\" permission."));
            if (req.projectId() == null) throw ApiException.rule("Choose the project.", Map.of("projectId", "Choose the project"));
            if (Normalizer.isBlank(req.role())) throw ApiException.rule("Job title is required.", Map.of("role", "Job title is required"));
            if (place && req.lineItemId() == null)
                throw ApiException.rule("PO line needed.", Map.of("lineItemId", "Placing them now needs the PO line: pick it, or reserve the position until the PO arrives."));
            replacing = Normalizer.isBlank(req.replacing()) ? null : req.replacing().trim();
            String note = "Replacement position requested for " + who(e) + (replacing == null ? "" : ", replacing " + replacing)
                    + (Normalizer.isBlank(req.notes()) ? "" : ". " + req.notes().trim());
            LocalDate from = req.availableFrom() != null ? req.availableFrom() : req.startDate() != null ? req.startDate() : clock.today();
            var dto = poService.createVacancy(new com.poms.web.dto.PoDtos.VacancyCreateRequest(req.projectId(), req.role().trim(), req.lineItemId(),
                    req.monthlyRate(), from, null, note.length() > 500 ? note.substring(0, 500) : note, true, e.getTeam(), e.getSeniority()));
            v = vacancies.findById(dto.id()).orElseThrow();
            messages.add("Vacancy " + v.getCode() + " opened (" + v.getRole() + ", " + v.getProject().getName() + ").");
        }
        v.setRequestedFor(e);
        String where = v.hasPo() ? v.getLineItem().getPurchaseOrder().getPoNumber() + " / line " + v.getLineItem().getLineNumber() : "no PO yet";
        if (req.vacancyId() == null) {
            messages.add("Reserved for " + who(e) + " on " + where + (replacing == null ? "" : ", replacing " + replacing) + ".");
            audit.record("REPLACEMENT_REQUESTED", "Employee", e.getId(), e.getEmployeeId(), "New position " + v.getRole() + " (" + where
                    + ", vacancy " + v.getCode() + ") requested for them" + (replacing == null ? "" : ", replacing " + replacing));
        }
        if (place) placeOnPosition(e, v, req.startDate(), replacing, where, messages);
        return new LifecycleChange(detail(e), DtoMapper.vacancy(v, clock.today()), messages);
    }

    /** {@code hire} replaces {@code leaver}: closes the leaver's open replacement vacancy with the hire (opening one first if needed). */
    private VacantPosition linkReplacement(Employee hire, Employee leaver, LocalDate leaverLwd, LocalDate from) {
        if (hire.getId().equals(leaver.getId()))
            throw ApiException.rule("Can't replace themselves.", Map.of("leaverId", "Choose someone else."));
        VacantPosition filled = vacancies.findByVacatedById(leaver.getId()).stream().filter(v -> v.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
        if (filled != null)
            throw ApiException.conflict("Already replaced.", Map.of("leaverId", who(leaver) + " was already replaced by " + who(filled.getFilledBy())
                    + " (vacancy " + filled.getCode() + ")."));
        // no loops: the leaver can't be someone who (directly or further on) replaced this hire
        for (VacantPosition v = vacancies.findByVacatedById(hire.getId()).stream().filter(x -> x.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
             v != null && v.getFilledBy() != null;
             v = vacancies.findByVacatedById(v.getFilledBy().getId()).stream().filter(x -> x.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null))
            if (v.getFilledBy().getId().equals(leaver.getId()))
                throw ApiException.rule("That would be a loop.", Map.of("leaverId", who(leaver) + " came after " + who(hire) + " in the replacement history."));
        if (leaver.getStatus() == EmployeeStatus.HIRED) {
            if (leaverLwd == null)
                throw ApiException.rule("Last working day needed.", Map.of("replacedLastWorkingDay",
                        "Enter " + leaver.getFullName() + "'s last working day to record the resignation."));
            setLastWorkingDay(leaver.getId(), new LastWorkingDayRequest(leaverLwd, true, true));
        }
        VacantPosition v = vacancies.findLiveByVacatedById(leaver.getId()).stream().findFirst().map(this::notHeld).orElse(null);
        if (v == null) {
            PoAssignment a = assignments.findByEmployeeIdOrderByStartDateDesc(leaver.getId()).stream().reduce(EmployeeService::later)
                    .orElseThrow(() -> ApiException.rule("No position to replace.", Map.of("leaverId", who(leaver) + " was never on a PO line.")));
            leaver.setReplacementRequested(true);
            LocalDate available = leaver.getLastWorkingDay() != null ? leaver.getLastWorkingDay().plusDays(1) : from;
            v = vacancies.save(new VacantPosition(a.getLineItem(), a.getMonthlyRate(), leaver.getRole(), leaver, available));
            v.setProject(a.getProject());
        }
        v.fill(hire, from);
        String where = v.hasPo() ? " (" + v.getLineItem().getPurchaseOrder().getPoNumber() + " line " + v.getLineItem().getLineNumber() + ", vacancy " + v.getCode() + " closed)" : " (vacancy " + v.getCode() + " closed)";
        audit.record("REPLACEMENT_RECORDED", "Employee", hire.getId(), hire.getEmployeeId(), "Replacing " + who(leaver) + where);
        audit.record("REPLACEMENT_RECORDED", "Employee", leaver.getId(), leaver.getEmployeeId(), "Replaced by " + who(hire) + where);
        return v;
    }

    /** The same request with a hire date (the placeholder used while the real one isn't known). */
    private static CreateEmployeeRequest withHireDate(CreateEmployeeRequest r, LocalDate d) {
        return new CreateEmployeeRequest(r.employeeId(), r.autoGenerateId(), r.fullName(), r.email(), r.phone(), r.role(), d,
                r.monthlySalary(), r.skills(), r.experienceYears(), r.lineItemId(), r.vacancyId(), r.poStartDate(), r.extra(),
                r.replacesEmployeeId(), r.replacedLastWorkingDay(), r.additionalHeadcount(), r.unitPrice(), r.hireDatePending(), r.talentCandidateId(), r.linkedin());
    }

    private static void apply(Employee e, String name, String email, String phone, String role, LocalDate hire,
                              java.math.BigDecimal salary, String skills, Integer exp) {
        e.setFullName(name.trim());
        boolean noEmail = Normalizer.isBlank(email), noPhone = Normalizer.isBlank(phone);
        e.setEmail(noEmail ? null : email.trim());
        e.setEmailNormalized(noEmail ? null : Normalizer.email(email));
        e.setPhone(Phones.entered(e.getPhone(), phone));
        e.setPhoneNormalized(noPhone ? null : Normalizer.phone(phone));
        e.setRole(role.trim());
        e.setHireDate(hire);
        e.setMonthlySalary(salary);
        e.setSkills(skills);
        e.setExperienceYears(exp);
    }

    /**
     * The profile's fields come in groups, each with its own permission (HR details, contact details, salary...). The
     * Edit window sends every field back, so a field is refused only when its value actually changes.
     */
    private static void checkFieldPermissions(Employee e, UpdateEmployeeRequest req, String newCode, LocalDate hire,
                                              String email, String phone, java.math.BigDecimal salary, boolean seesBudget) {
        Map<String, String> refused = new LinkedHashMap<>();
        Extra x = req.extra();
        need(refused, Permission.EDIT_NAME_ID, "fullName", "the name", !sameText(e.getFullName(), req.fullName()));
        need(refused, Permission.EDIT_NAME_ID, "employeeId", "the Employee ID", !newCode.equals(e.getEmployeeId()));
        need(refused, Permission.EDIT_CONTACTS, "email", "the email address", !sameText(lower(e.getEmail()), lower(email)));
        need(refused, Permission.EDIT_CONTACTS, "phone", "the phone number", !sameText(Normalizer.phone(e.getPhone()), Normalizer.phone(phone)));
        need(refused, Permission.EDIT_HR, "role", "the job title", !sameText(e.getRole(), req.role()));
        need(refused, Permission.EDIT_HR, "hireDate", "the hire date", !Objects.equals(e.getHireDate(), hire) || (e.isHireDatePending() && req.hireDate() != null));
        need(refused, Permission.EDIT_SKILLS, "skills", "the skills", !sameText(e.getSkills(), req.skills()));
        need(refused, Permission.EDIT_SKILLS, "experienceYears", "the years of experience", !Objects.equals(e.getExperienceYears(), req.experienceYears()));
        need(refused, Permission.EDIT_SALARY, "monthlySalary", "the salary", !sameAmount(e.getMonthlySalary(), salary));
        if (x != null) {
            need(refused, Permission.EDIT_NAME_ID, "shortName", "the short name", !sameText(e.getShortName(), x.shortName()));
            need(refused, Permission.EDIT_HR, "seniority", "the seniority", !sameText(e.getSeniority(), x.seniority()));
            need(refused, Permission.EDIT_HR, "recruiter", "the recruiter", !sameText(e.getRecruiter(), x.recruiter()));
            need(refused, Permission.EDIT_HR, "noticePeriod", "the notice period", !sameText(e.getNoticePeriod(), x.noticePeriod()));
            need(refused, Permission.EDIT_HR, "contractEndDate", "the contract end date", !Objects.equals(e.getContractEndDate(), x.contractEndDate()));
            if (seesBudget) need(refused, Permission.EDIT_BUDGET, "positionBudget", "the position budget", !sameAmount(e.getPositionBudget(), x.positionBudget()));
            need(refused, Permission.EMPLOYEES_RESIGN, "resignedOn", "the resignation date", !Objects.equals(e.getResignedOn(), x.resignedOn()));
            need(refused, Permission.EMPLOYEES_RESIGN, "resignationReason", "the resignation reason", !sameText(e.getResignationReason(), x.resignationReason()));
        }
        if (!refused.isEmpty())
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "You may not change some of these fields.", refused);
    }

    private static void need(Map<String, String> refused, Permission p, String field, String what, boolean changed) {
        if (changed && !com.poms.security.Access.can(p))
            refused.put(field, "Changing " + what + " needs the \"" + p.label() + "\" permission.");
    }

    private static boolean sameText(String a, String b) {
        String x = Normalizer.isBlank(a) ? null : a.trim().replaceAll("\\s+", " ");
        String y = Normalizer.isBlank(b) ? null : b.trim().replaceAll("\\s+", " ");
        return Objects.equals(x, y);
    }

    private static String lower(String s) { return s == null ? null : s.toLowerCase(java.util.Locale.ROOT); }

    private static boolean sameAmount(java.math.BigDecimal a, java.math.BigDecimal b) {
        return a == null ? b == null : b != null && a.compareTo(b) == 0;
    }

    private static void applyExtra(Employee e, Extra x) {
        if (x == null) return;
        e.setShortName(blankToNull(x.shortName()));
        if (com.poms.security.Access.can(Permission.TEAMS)) e.setTeam(blankToNull(x.team()));   // the team is its own permission
        e.setRecruiter(blankToNull(x.recruiter()));
        e.setSeniority(blankToNull(x.seniority()));
        e.setNoticePeriod(blankToNull(x.noticePeriod()));
        e.setPositionBudget(x.positionBudget());
        e.setResignationReason(blankToNull(x.resignationReason()));
        e.setResignedOn(x.resignedOn());
        // notes are a history of their own now (EmployeeNoteService): editing the profile leaves the latest note as it is
        if (e.getId() == null) e.setNotes(blankToNull(x.notes()));
        e.setContractEndDate(x.contractEndDate());
    }

    /**
     * Contracts run one year from the hire date and renew yearly: joined 1 Jan 2025 -> ends 31 Dec 2025, joined
     * 1 Feb 2025 -> ends 31 Jan 2026. For someone still working past their first year, the end of the yearly term
     * they are in now (the first term end on or after today) is returned.
     */
    public static LocalDate defaultContractEnd(LocalDate hireDate, LocalDate today) {
        if (hireDate == null) return null;
        int years = 1;
        LocalDate end = termEnd(hireDate, years);
        while (end.isBefore(today)) end = termEnd(hireDate, ++years);
        return end;
    }

    /** The day before the n-th anniversary; a 29 Feb hire's anniversary is 1 Mar in non-leap years (ends 28 Feb). */
    private static LocalDate termEnd(LocalDate hire, int years) {
        LocalDate anniversary = hire.plusYears(years);
        if (hire.getMonthValue() == 2 && hire.getDayOfMonth() == 29 && !anniversary.isLeapYear()) anniversary = anniversary.plusDays(1);
        return anniversary.minusDays(1);
    }

    static String blankToNull(String s) { return Normalizer.isBlank(s) ? null : s.trim(); }

    private static String who(Employee e) {
        return e.getFullName() + " (" + e.getStatus().name().charAt(0) + e.getStatus().name().substring(1).toLowerCase() + ")";
    }

    private static boolean contains(String hay, String needle) {
        return hay != null && hay.toLowerCase(Locale.ROOT).contains(needle);
    }
}
