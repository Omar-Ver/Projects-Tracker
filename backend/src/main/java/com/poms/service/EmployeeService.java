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

    private final EmployeeRepository employees;
    private final LwdReminderRepository lwdReminders;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final PurchaseOrderService poService;
    private final ClockService clock;
    private final InvoiceRepository invoices;
    private final SettingsService settings;
    private final AuditService audit;
    private final ProjectRepository projects;
    private final EmployeeRewardRepository rewards;
    private final SalaryChangeRepository salaryChanges;

    public EmployeeService(EmployeeRepository employees, PoAssignmentRepository assignments,
                           VacantPositionRepository vacancies, PurchaseOrderService poService,
                           ClockService clock, InvoiceRepository invoices, SettingsService settings, AuditService audit,
                           ProjectRepository projects, EmployeeRewardRepository rewards,
                           SalaryChangeRepository salaryChanges, LwdReminderRepository lwdReminders) {
        this.lwdReminders = lwdReminders;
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
                .filter(e -> status == null || status.isBlank() || e.displayStatus(today).equalsIgnoreCase(status))
                .map(e -> DtoMapper.summary(e, current.getOrDefault(e.getId(), last.get(e.getId())), today, projectWithoutPo.get(e.getId())))
                .filter(s -> needles.isEmpty() || needles.stream().anyMatch(n -> matches(s, n, field)))
                .sorted(Comparator.comparing(EmployeeSummary::employeeId))
                .toList();
    }

    /** The search box's terms: split on , ; | tab and new lines (not spaces, so "Sarah Mitchell" stays one term). */
    public static List<String> searchTerms(String q) {
        if (q == null || q.isBlank()) return List.of();
        return Arrays.stream(q.split("[,;|\\t\\r\\n]+")).map(s -> s.trim().toLowerCase(Locale.ROOT)).filter(s -> !s.isEmpty()).distinct().toList();
    }

    public static final Set<String> SEARCH_FIELDS = Set.of("hrCode", "name", "email", "phone", "role", "po", "project", "team");

    private static boolean matches(EmployeeSummary s, String needle, String field) {
        String phoneNeedle = Normalizer.phone(needle);
        if (field != null && !field.isBlank()) return switch (field) {
            case "hrCode" -> contains(s.employeeId(), needle);
            case "name" -> contains(s.fullName(), needle) || contains(s.shortName(), needle);
            case "email" -> contains(s.email(), needle);
            case "phone" -> phoneNeedle.length() >= 3 && s.phone() != null && Normalizer.phone(s.phone()).contains(phoneNeedle);
            case "role" -> contains(s.role(), needle);
            case "po" -> contains(s.currentPoNumber(), needle);
            case "project" -> contains(s.projectName(), needle);
            case "team" -> contains(s.team(), needle);
            default -> false;
        };
        return contains(s.employeeId(), needle) || contains(s.fullName(), needle)
                || contains(s.email(), needle) || contains(s.role(), needle) || contains(s.currentPoNumber(), needle)
                || contains(s.projectName(), needle)
                || contains(s.shortName(), needle) || contains(s.team(), needle)
                // phone is optional (imported records may have none)
                || (phoneNeedle.length() >= 3 && s.phone() != null && Normalizer.phone(s.phone()).contains(phoneNeedle));
    }

    /** Bulk edit of one person: only the fields given change (an empty text clears it). Resigned: administrators only. */
    @Transactional
    public String bulkEdit(Long id, BulkEditRequest req) {
        Employee e = find(id);
        if (e.getStatus() == EmployeeStatus.RESIGNED && !com.poms.security.Access.can(Permission.ADMIN))
            throw ApiException.rule("Resigned: only an administrator can change this profile.");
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
        String nEmail = Normalizer.email(email);
        String nPhone = Normalizer.phone(phone);
        if (!Normalizer.isBlank(employeeId)) {
            employees.findByEmployeeIdIgnoreCase(Normalizer.employeeId(employeeId))
                    .filter(e -> !e.getId().equals(excludeId))
                    .ifPresent(e -> conflicts.put("employeeId", "Employee ID " + e.getEmployeeId() + " is already assigned to " + who(e) + "."));
        }
        if (!Normalizer.isBlank(nEmail)) {
            employees.findByEmailNormalized(nEmail).filter(e -> !e.getId().equals(excludeId))
                    .ifPresent(e -> conflicts.put("email", "Email already registered to " + e.getEmployeeId() + " - " + who(e) + "."));
        }
        if (!Normalizer.isBlank(nPhone) && nPhone.replace("+", "").length() >= 7) {
            employees.findByPhoneNormalized(nPhone).filter(e -> !e.getId().equals(excludeId))
                    .ifPresent(e -> conflicts.put("phone", "Phone number already registered to " + e.getEmployeeId() + " - " + who(e) + "."));
        }
        return new UniquenessResult(conflicts.isEmpty(), conflicts, nEmail, nPhone);
    }

    // ================================================================== onboarding (Module A)

    @Transactional
    public EmployeeDetail create(CreateEmployeeRequest req) {
        String code = Normalizer.isBlank(req.employeeId())
                ? (req.autoGenerateId() ? nextEmployeeId().employeeId() : null)
                : Normalizer.employeeId(req.employeeId());
        if (code == null)
            throw ApiException.rule("Employee ID is required.", Map.of("employeeId", "Enter an Employee ID or choose auto-generate."));
        if (!code.matches("^[A-Z0-9][A-Z0-9_-]{1,29}$"))
            throw ApiException.rule("Invalid Employee ID.", Map.of("employeeId", "Use letters, digits, '-' or '_' (e.g. EMP-1042)."));

        UniquenessResult u = checkUnique(code, req.email(), req.phone(), null);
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
                throw ApiException.rule("This position is on hold.", Map.of("allocation", "Vacancy #" + vacancy.getId() + " is on hold: resume it first (Vacancies page)."));
            if (vacancy.getStatus() != VacancyStatus.OPEN)
                throw ApiException.rule("Vacancy is no longer open.", Map.of("allocation", "This vacant position has already been " + vacancy.getStatus().name().toLowerCase() + "."));
            if (!vacancy.hasPo()) {
                // onboarding before the PO arrives is its own permission (administrators by default)
                if (!com.poms.security.Access.can(Permission.HIRE_WITHOUT_PO))
                    throw ApiException.rule("This position has no PO yet.", Map.of("allocation", "Assign a PO line to vacancy #" + vacancy.getId()
                            + " first (Projects or Purchase orders). Onboarding before the PO arrives needs the \"Onboard without a PO\" permission."));
                if (pastLeaver)
                    throw ApiException.rule("Already left.", Map.of("allocation", "Someone who has already left can't be onboarded into a position without a PO."));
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
        // a special unit price for this person instead of the line's (or the vacancy's)
        if (req.unitPrice() != null && req.unitPrice().compareTo(rate) != 0) {
            if (!com.poms.security.Access.can(Permission.POS))
                throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "Setting a special unit price needs the \"POs & Vacancies\" permission.", null);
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
        if (poStart.isAfter(po.getEndDate()))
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
        if (!com.poms.security.Access.seesBudget()) e.setPositionBudget(null);   // not theirs to set: the line / vacancy default applies
        if (!com.poms.security.Access.seesSalary()) e.setMonthlySalary(null);
        if (e.getPositionBudget() == null && vacancy != null) e.setPositionBudget(vacancy.getPositionBudget());
        if (vacancy != null && vacancy.getTeam() != null && e.getTeam() == null) e.setTeam(vacancy.getTeam());   // joins the position's team
        if (e.getPositionBudget() == null) e.setPositionBudget(lineItem.getPositionBudget());   // default from the line
        if (e.getContractEndDate() == null) e.setContractEndDate(defaultContractEnd(e.getHireDate(), clock.today()));   // yearly contract
        e.setStatus(EmployeeStatus.HIRED);
        employees.saveAndFlush(e);

        PoAssignment first = new PoAssignment(e, lineItem, poStart, rate);
        if (vacancy != null) first.setProject(vacancy.getProject());
        assignments.save(first);
        if (vacancy != null) vacancy.fill(e, poStart);
        if (linkLeaver != null) linkReplacement(e, find(linkLeaver), req.replacedLastWorkingDay(), poStart);
        audit.record("EMPLOYEE_ONBOARDED", "Employee", e.getId(), code, e.getFullName() + " → " + po.getPoNumber() + " / line "
                + lineItem.getLineNumber() + " from " + poStart + (vacancy != null ? " (fills vacancy #" + vacancy.getId() + ")" : ""));
        audit.record("EMPLOYEE_ASSIGNED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + lineItem.getLineNumber(),
                code + " " + e.getFullName() + " billed from " + poStart + (vacancy != null ? ", fills vacancy #" + vacancy.getId() : ""));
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

    /**
     * Onboards someone into a vacant position that has no PO yet: they are hired and the position is filled, but
     * nothing is billed until a PO line is assigned to the position (then they go on that line, from their start).
     */
    private EmployeeDetail onboardWithoutPo(CreateEmployeeRequest req, String code, VacantPosition vacancy) {
        Employee e = new Employee(code);
        e.setSystemEmployeeId(req.autoGenerateId());
        apply(e, req.fullName(), req.email(), req.phone(), req.role(), req.hireDate(), req.monthlySalary(), req.skills(), req.experienceYears());
        applyExtra(e, req.extra());
        if (!com.poms.security.Access.seesBudget()) e.setPositionBudget(null);
        if (!com.poms.security.Access.seesSalary()) e.setMonthlySalary(null);
        if (e.getPositionBudget() == null) e.setPositionBudget(vacancy.getPositionBudget());
        if (vacancy.getTeam() != null && e.getTeam() == null) e.setTeam(vacancy.getTeam());
        if (e.getContractEndDate() == null) e.setContractEndDate(defaultContractEnd(e.getHireDate(), clock.today()));
        e.setStatus(EmployeeStatus.HIRED);
        employees.saveAndFlush(e);
        vacancy.fill(e, req.hireDate());
        String project = vacancy.effectiveProject() == null ? "no project" : vacancy.effectiveProject().getName();
        audit.record("EMPLOYEE_ONBOARDED", "Employee", e.getId(), code, e.getFullName() + " → " + project
                + " without a PO (fills vacancy #" + vacancy.getId() + "); goes on the PO line when one is assigned to the position");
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
        if (from.isBefore(ProRata.earliestBillable(po.getStartDate())) || to.isAfter(po.getEndDate()))
            throw ApiException.rule("Outside the PO period.", Map.of("startDate", where + " runs " + po.getStartDate() + " to " + po.getEndDate()
                    + " (work from " + ProRata.earliestBillable(po.getStartDate()) + ", the month before it starts, can be billed on it too)."));
        if (e.getLastWorkingDay() != null && from.isAfter(e.getLastWorkingDay()))
            throw ApiException.rule("After the last working day.", Map.of("startDate", e.getEmployeeId() + "'s last working day is " + e.getLastWorkingDay() + "."));
        String endLimit = periodEndProblem(e, to);
        if (endLimit != null) throw ApiException.rule("Past the contract.", Map.of("endDate", endLimit));
        // Overlaps are allowed (several people can share a line over the same time, and history may cross other PO
        // work); they are only noted in the activity log.
        List<String> overlaps = new ArrayList<>();
        for (PoAssignment a : assignments.findByEmployeeIdOrderByStartDateDesc(id)) {
            LocalDate aEnd = a.getEndDate() == null ? LocalDate.MAX : a.getEndDate();
            if (!from.isAfter(aEnd) && !to.isBefore(a.getStartDate()))
                overlaps.add(a.getLineItem().getPurchaseOrder().getPoNumber() + " line " + a.getLineItem().getLineNumber());
        }
        java.math.BigDecimal rate = req.monthlyRate() != null ? req.monthlyRate() : li.getMonthlyRate();
        PoAssignment a = new PoAssignment(e, li, from, rate);
        if (req.projectId() != null && !req.projectId().equals(po.getProject().getId()))
            a.setProject(projects.findById(req.projectId()).orElseThrow(() -> ApiException.rule("Project not found.", Map.of("projectId", "Project not found."))));
        a.close(to, ADDED_LATER);
        assignments.save(a);
        String note = "";
        if (from.isBefore(e.getHireDate())) { note = "; hire date " + e.getHireDate() + " → " + from; e.setHireDate(from); }
        if (!overlaps.isEmpty()) note += "; overlaps " + String.join(", ", overlaps);
        audit.record("PO_HISTORY_ADDED", "Employee", id, e.getEmployeeId(), where + " from " + from + " to " + to + " at " + rate + "/mo (added later)" + note);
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

    /** Removes past PO work that was added by hand, unless it has been billed on an issued invoice. */
    @Transactional
    public EmployeeDetail removePastAssignment(Long id, Long assignmentId) {
        Employee e = find(id);
        PoAssignment a = assignments.findById(assignmentId).filter(x -> x.getEmployee().getId().equals(id))
                .orElseThrow(() -> ApiException.notFound("PO history entry not found."));
        if (!ADDED_LATER.equals(a.getEndReason()))
            throw ApiException.rule("Only PO work that was added later can be removed here.");
        String poNo = a.getLineItem().getPurchaseOrder().getPoNumber(), line = a.getLineItem().getLineNumber();
        List<String> billed = invoices.findAll().stream().filter(inv -> inv.getLines().stream().anyMatch(l -> l.getEmployeeCode().equals(e.getEmployeeId())
                && l.getPoNumber().equals(poNo) && l.getLineNumber().equals(line)
                && !l.getPeriodTo().isBefore(a.getStartDate()) && !l.getPeriodFrom().isAfter(a.getEndDate()))).map(Invoice::getInvoiceNumber).toList();
        if (!billed.isEmpty())
            throw ApiException.rule("Already invoiced.", Map.of("assignment", "This period is billed on issued invoice(s) " + String.join(", ", billed) + "."));
        assignments.delete(a);
        audit.record("PO_HISTORY_REMOVED", "Employee", id, e.getEmployeeId(), poNo + " line " + line + " " + a.getStartDate() + " to " + a.getEndDate());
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
        List<String> billed = invoices.findNumbersByEmployeeCode(e.getEmployeeId());
        if (!billed.isEmpty())
            throw ApiException.rule(e.getEmployeeId() + " is billed on issued invoice(s) " + String.join(", ", billed)
                    + ", so the record must be kept. Set a last working day instead, or delete those invoices first.");
        List<String> notes = new ArrayList<>();
        for (VacantPosition v : vacancies.findByFilledById(id)) {
            v.reopen();
            notes.add("vacancy #" + v.getId() + " re-opened");
        }
        for (VacantPosition v : vacancies.findByVacatedById(id)) {
            if (v.getStatus() == VacancyStatus.FILLED) v.setVacatedBy(null);
            else { vacancies.delete(v); notes.add("vacancy #" + v.getId() + " removed"); }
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

        UniquenessResult u = checkUnique(codeChanged ? newCode : null, email, phone, id);
        if (!u.available()) throw ApiException.conflict("Duplicate employee data detected.", u.conflicts());
        if (e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(req.hireDate()))
            throw ApiException.rule("Invalid hire date.", Map.of("hireDate", "Hire date cannot be after the last working day."));

        LocalDate oldHire = e.getHireDate();
        LocalDate oldResigned = e.getResignedOn();
        if (codeChanged) { e.setEmployeeId(newCode); e.setSystemEmployeeId(false); }
        apply(e, req.fullName(), email, phone, req.role(), req.hireDate(), salary,
                req.skills(), req.experienceYears());
        applyExtra(e, req.extra());
        if (!seesBudget) e.setPositionBudget(budget);
        // Keep the first assignment aligned with a corrected hire date.
        if (!oldHire.equals(req.hireDate())) {
            assignments.findByEmployeeIdOrderByStartDateDesc(id).stream()
                    .filter(a -> a.getStartDate().equals(oldHire)).findFirst()
                    .ifPresent(a -> a.setStartDate(req.hireDate()));
        }
        audit.record("EMPLOYEE_UPDATED", "Employee", id, e.getEmployeeId(),
                e.getFullName() + (codeChanged ? "; Employee ID " + oldCode + " → " + newCode : ""));
        // A resignation date entered (or changed) here is the last working day: Resigned once it has passed
        // (Resigning until then), with the contract ending on it.
        if (e.getResignedOn() != null && !e.getResignedOn().equals(oldResigned) && !e.getResignedOn().equals(e.getLastWorkingDay()))
            applyResignationDate(e, e.getResignedOn());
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
                messages.add("Replacement vacancy #" + v.getId() + " removed.");
                if (v.hasPo()) {
                    PurchaseOrder po = v.getLineItem().getPurchaseOrder();
                    audit.record("VACANCY_REMOVED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + v.getLineItem().getLineNumber(),
                            "vacancy #" + v.getId() + " removed: " + e.getEmployeeId() + "'s resignation was undone");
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
                messages.add("Replacement already hired: vacancy #" + alreadyFilled.getId() + " was filled by "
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
                messages.add("Replacement vacancy #" + v.getId() + " kept, now available from " + lwd.plusDays(1) + ".");
            }
        } else if (Boolean.FALSE.equals(decision)) {
            e.setReplacementRequested(false);
            for (VacantPosition v : openFromThisEmployee) {
                v.setStatus(VacancyStatus.CANCELLED);
                messages.add("Replacement vacancy #" + v.getId() + " cancelled - allocation will be released after " + lwd + ".");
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
                    "vacancy #" + created.getId() + " to replace " + e.getEmployeeId() + ", available from " + created.getAvailableFrom());
        }
        return new LifecycleChange(detail(e), DtoMapper.vacancy(created, clock.today()), messages);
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
                    "vacancy #" + created.getId() + " to replace " + e.getEmployeeId() + ", from the day after their last working day (not set yet)");
        }
        return new LifecycleChange(detail(e), DtoMapper.vacancy(created, clock.today()), messages);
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
                throw ApiException.rule("This position is on hold.", Map.of("lineItemId", "Vacancy #" + vacancy.getId() + " is on hold: resume it first (Vacancies page)."));
            if (vacancy.getStatus() != VacancyStatus.OPEN)
                throw ApiException.rule("Vacancy is no longer open.", Map.of("lineItemId", "This vacant position is " + vacancy.getStatus().name().toLowerCase() + "."));
            if (!vacancy.hasPo())
                throw ApiException.rule("This position has no PO yet.", Map.of("lineItemId", "Assign a PO line to vacancy #" + vacancy.getId() + " first."));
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

        VacantPosition backfill = null;
        String fromProject = null;
        if (current != null) {
            current.close(req.effectiveDate().minusDays(1), "TRANSFERRED");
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
        if (chosen != null && !chosen.getId().equals(to.getProject().getId())) moved.setProject(chosen);
        assignments.save(moved);
        if (vacancy != null) vacancy.fill(e, req.effectiveDate());
        assignments.flush();

        String toProject = moved.effectiveProject().getName();
        String projectNote = fromProject == null ? "" : fromProject.equals(toProject)
                ? " (same project: " + toProject + ")" : " (project " + fromProject + " → " + toProject + ")";
        String reason = Normalizer.isBlank(req.reason()) ? "" : "; reason: " + req.reason().trim();
        audit.record("EMPLOYEE_TRANSFERRED", "Employee", id, e.getEmployeeId(), "→ " + to.getPoNumber()
                + " / line " + target.getLineNumber() + " from " + req.effectiveDate() + projectNote
                + (vacancy != null ? ", fills vacancy #" + vacancy.getId() : "") + titleNote + budgetNote + salaryNote + reason);
        audit.record("EMPLOYEE_ASSIGNED", "PurchaseOrder", to.getId(), to.getPoNumber() + " / line " + target.getLineNumber(),
                e.getEmployeeId() + " " + e.getFullName() + " re-allocated in from " + req.effectiveDate());
        if (current != null) {
            PurchaseOrder from = current.getLineItem().getPurchaseOrder();
            audit.record("EMPLOYEE_RELEASED", "PurchaseOrder", from.getId(), from.getPoNumber() + " / line " + current.getLineItem().getLineNumber(),
                    e.getEmployeeId() + " " + e.getFullName() + " re-allocated out after " + req.effectiveDate().minusDays(1)
                            + (backfill != null ? "; backfill vacancy #" + backfill.getId() + " opened" : ""));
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
                    "Replacement vacancy #" + v.getId() + " cancelled. Reason: " + why);
        return DtoMapper.vacancy(v, clock.today());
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
            audit.record("VACANCY_ON_HOLD", "Employee", v.getVacatedBy().getId(), v.getVacatedBy().getEmployeeId(), "Replacement vacancy #" + v.getId() + ": " + text);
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
            audit.record("VACANCY_RESUMED", "Employee", v.getVacatedBy().getId(), v.getVacatedBy().getEmployeeId(), "Replacement vacancy #" + v.getId() + ": " + text);
        return DtoMapper.vacancy(v, clock.today());
    }

    /** An entry in the history of the vacancy's PO (or its project while it has no PO). */
    private void recordOnVacancy(VacantPosition v, String action, String text) {
        if (v.hasPo())
            audit.record(action, "PurchaseOrder", v.getLineItem().getPurchaseOrder().getId(), "vacancy #" + v.getId(),
                    v.getLineItem().getPurchaseOrder().getPoNumber() + " / line " + v.getLineItem().getLineNumber() + ": " + text);
        else
            audit.record(action, "Project", v.getProject() == null ? null : v.getProject().getId(), "vacancy #" + v.getId(),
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
                throw ApiException.conflict("Already has a replacement vacancy.", Map.of("vacatedByEmployeeId", who(leaver) + " already has replacement vacancy #"
                        + other.getId() + " (" + other.getStatus().name().toLowerCase() + (other.getFilledBy() != null ? ", filled by " + who(other.getFilledBy()) : "") + ")."));
        }
        if (filler != null && fillerChanged) {
            VacantPosition other = vacancies.findByFilledById(filler.getId()).stream()
                    .filter(x -> !x.getId().equals(v.getId()) && x.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
            if (other != null)
                throw ApiException.conflict("Already fills a vacancy.", Map.of("filledByEmployeeId", who(filler) + " already fills vacancy #" + other.getId()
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
        for (Employee x : people) audit.record("VACANCY_LINKS_CHANGED", "Employee", x.getId(), x.getEmployeeId(), "Vacancy #" + v.getId() + ": " + text);
        return DtoMapper.vacancy(v, clock.today());
    }

    private static String tag(Employee e) { return e.getEmployeeId() + " " + e.getFullName(); }

    // ================================================================== one position, one person

    /** A held vacancy can't be filled: it has to be resumed first. */
    private VacantPosition notHeld(VacantPosition v) {
        if (v.getStatus() == VacancyStatus.ON_HOLD)
            throw ApiException.rule("This position is on hold.", Map.of("replacesEmployeeId", "Vacancy #" + v.getId() + " is on hold: resume it first (Vacancies page)."));
        return v;
    }

    /** Open (or on hold) vacancies on a PO line. */
    // on hold still holds its slot
    private List<VacantPosition> openOnLine(PoLineItem li) {
        return vacancies.findByLineItemId(li.getId()).stream().filter(v -> v.getStatus().isLive()).toList();
    }

    private void checkDuplicateVacancy(PoLineItem li, Boolean allowed) { poService.checkDuplicateVacancy(li, allowed); }

    /** "Sarah (EMP-1001, Resigning, last day 2026-12-31) and open vacancy #4", or null when nobody holds the line. */
    private String lineHolders(PoLineItem li) {
        List<String> parts = new ArrayList<>();
        for (PoAssignment a : assignments.findByLineItemIdAndActiveTrue(li.getId())) {
            Employee x = a.getEmployee();
            parts.add(x.getFullName() + " (" + x.getEmployeeId() + ", " + x.getStatus().name().charAt(0) + x.getStatus().name().substring(1).toLowerCase()
                    + (x.getLastWorkingDay() != null ? ", last day " + x.getLastWorkingDay() : "") + ")");
        }
        for (VacantPosition v : openOnLine(li)) parts.add("open vacancy #" + v.getId());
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
                    + " was already replaced by " + who(filled.getFilledBy()) + " (vacancy #" + filled.getId() + "). Choose \"additional person\" if the line really needs one more."));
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
                "vacancy #" + v.getId() + " to replace " + leaver.getEmployeeId() + ", available from " + from);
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
        return DtoMapper.detail(e, list, created, clock.today(), replacementChain(e, all));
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
        LocalDate today = clock.today();
        List<ReplacementStep> out = new ArrayList<>();
        for (int i = 0; i < people.size(); i++) {
            Employee x = people.get(i);
            VacantPosition v = i == 0 ? null : byFiller.get(x.getId());
            out.add(new ReplacementStep(x.getId(), x.getEmployeeId(), x.getFullName(), x.getRole(), x.displayStatus(today), x.getLastWorkingDay(),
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
                    openVacancy.get(x.getId()), onLine));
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
                    + "; vacancy #" + current.getId() + " is open again");
            audit.record("REPLACEMENT_REMOVED", "Employee", old.getId(), old.getEmployeeId(), who(e) + " is no longer recorded as their replacement; vacancy #"
                    + current.getId() + " is open again");
        } else if (req.leaverId() == null) {
            throw ApiException.rule("Not recorded as replacing anyone.");
        }
        if (req.leaverId() != null) {
            PoAssignment mine = assignments.findFirstByEmployeeIdAndActiveTrue(id).orElse(null);
            linkReplacement(e, find(req.leaverId()), req.leaverLastWorkingDay(), mine != null ? mine.getStartDate() : e.getHireDate());
        }
        return detail(e);
    }

    /** {@code hire} replaces {@code leaver}: closes the leaver's open replacement vacancy with the hire (opening one first if needed). */
    private VacantPosition linkReplacement(Employee hire, Employee leaver, LocalDate leaverLwd, LocalDate from) {
        if (hire.getId().equals(leaver.getId()))
            throw ApiException.rule("Can't replace themselves.", Map.of("leaverId", "Choose someone else."));
        VacantPosition filled = vacancies.findByVacatedById(leaver.getId()).stream().filter(v -> v.getStatus() == VacancyStatus.FILLED).findFirst().orElse(null);
        if (filled != null)
            throw ApiException.conflict("Already replaced.", Map.of("leaverId", who(leaver) + " was already replaced by " + who(filled.getFilledBy())
                    + " (vacancy #" + filled.getId() + ")."));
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
        String where = v.hasPo() ? " (" + v.getLineItem().getPurchaseOrder().getPoNumber() + " line " + v.getLineItem().getLineNumber() + ", vacancy #" + v.getId() + " closed)" : " (vacancy #" + v.getId() + " closed)";
        audit.record("REPLACEMENT_RECORDED", "Employee", hire.getId(), hire.getEmployeeId(), "Replacing " + who(leaver) + where);
        audit.record("REPLACEMENT_RECORDED", "Employee", leaver.getId(), leaver.getEmployeeId(), "Replaced by " + who(hire) + where);
        return v;
    }

    private static void apply(Employee e, String name, String email, String phone, String role, LocalDate hire,
                              java.math.BigDecimal salary, String skills, Integer exp) {
        e.setFullName(name.trim());
        boolean noEmail = Normalizer.isBlank(email), noPhone = Normalizer.isBlank(phone);
        e.setEmail(noEmail ? null : email.trim());
        e.setEmailNormalized(noEmail ? null : Normalizer.email(email));
        e.setPhone(noPhone ? null : phone.trim());
        e.setPhoneNormalized(noPhone ? null : Normalizer.phone(phone));
        e.setRole(role.trim());
        e.setHireDate(hire);
        e.setMonthlySalary(salary);
        e.setSkills(skills);
        e.setExperienceYears(exp);
    }

    private static void applyExtra(Employee e, Extra x) {
        if (x == null) return;
        e.setShortName(blankToNull(x.shortName()));
        if (com.poms.security.Access.can(Permission.TEAMS)) e.setTeam(blankToNull(x.team()));   // the team is its own permission
        e.setRecruiter(blankToNull(x.recruiter()));
        e.setNoticePeriod(blankToNull(x.noticePeriod()));
        e.setPositionBudget(x.positionBudget());
        e.setResignationReason(blankToNull(x.resignationReason()));
        e.setResignedOn(x.resignedOn());
        e.setNotes(blankToNull(x.notes()));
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
