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
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final PurchaseOrderService poService;
    private final ClockService clock;
    private final InvoiceRepository invoices;
    private final SettingsService settings;
    private final AuditService audit;

    public EmployeeService(EmployeeRepository employees, PoAssignmentRepository assignments,
                           VacantPositionRepository vacancies, PurchaseOrderService poService,
                           ClockService clock, InvoiceRepository invoices, SettingsService settings, AuditService audit) {
        this.employees = employees; this.assignments = assignments; this.vacancies = vacancies;
        this.poService = poService; this.clock = clock;
        this.invoices = invoices; this.settings = settings; this.audit = audit;
    }

    // ================================================================== queries

    @Transactional(readOnly = true)
    public List<EmployeeSummary> list(String q, String status) {
        Map<Long, PoAssignment> current = assignments.findAllWithDetails().stream()
                .filter(PoAssignment::isActive)
                .collect(Collectors.toMap(a -> a.getEmployee().getId(), a -> a, (a, b) -> a));
        // For resigned employees show the last PO they were on.
        Map<Long, PoAssignment> last = assignments.findAllWithDetails().stream()
                .collect(Collectors.toMap(a -> a.getEmployee().getId(), a -> a,
                        (a, b) -> a.getStartDate().isAfter(b.getStartDate()) ? a : b));
        String needle = q == null ? "" : q.trim().toLowerCase(Locale.ROOT);
        String phoneNeedle = Normalizer.phone(needle);
        return employees.findAll().stream()
                .filter(e -> status == null || status.isBlank() || e.getStatus().name().equalsIgnoreCase(status))
                .map(e -> DtoMapper.summary(e, current.getOrDefault(e.getId(), last.get(e.getId()))))
                .filter(s -> needle.isEmpty() || contains(s.employeeId(), needle) || contains(s.fullName(), needle)
                        || contains(s.email(), needle) || contains(s.role(), needle) || contains(s.currentPoNumber(), needle)
                        || contains(s.projectName(), needle)
                        || (phoneNeedle.length() >= 3 && Normalizer.phone(s.phone()).contains(phoneNeedle)))
                .sorted(Comparator.comparing(EmployeeSummary::employeeId))
                .toList();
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

        // Mandatory PO allocation: a free line item slot or an open vacancy.
        PoLineItem lineItem;
        VacantPosition vacancy = null;
        java.math.BigDecimal rate;
        if (req.vacancyId() != null) {
            vacancy = vacancies.findById(req.vacancyId()).orElseThrow(() -> ApiException.rule("Vacancy not found.",
                    Map.of("allocation", "Selected vacant position does not exist.")));
            if (vacancy.getStatus() != VacancyStatus.OPEN)
                throw ApiException.rule("Vacancy is no longer open.", Map.of("allocation", "This vacant position has already been " + vacancy.getStatus().name().toLowerCase() + "."));
            lineItem = vacancy.getLineItem();
            rate = vacancy.getMonthlyRate();
        } else if (req.lineItemId() != null) {
            lineItem = poService.findLineItem(req.lineItemId());
            if (PurchaseOrderService.available(lineItem, poService.slotUsage()) <= 0)
                throw ApiException.rule("No free slot on this line item.", Map.of("allocation",
                        "PO " + lineItem.getPurchaseOrder().getPoNumber() + " line " + lineItem.getLineNumber()
                                + " is fully allocated. Pick another line item or an open vacant position."));
            rate = lineItem.getMonthlyRate();
        } else {
            throw ApiException.rule("PO allocation is required.", Map.of("allocation",
                    "Every hire must be linked to a PO Number and Line Item (or an open vacant position)."));
        }
        PurchaseOrder po = lineItem.getPurchaseOrder();
        if (po.getStatus() != PoStatus.ACTIVE)
            throw ApiException.rule("PO is closed.", Map.of("allocation", "PO " + po.getPoNumber() + " is closed."));
        // PO start date: when billing on this PO starts (defaults to the hire date; may be later, never earlier).
        LocalDate poStart = req.poStartDate() != null ? req.poStartDate() : req.hireDate();
        if (poStart.isBefore(req.hireDate()))
            throw ApiException.rule("PO start date before hire date.", Map.of("poStartDate",
                    "The PO start date can't be before the hire date (" + req.hireDate() + ")."));
        if (poStart.isAfter(po.getEndDate()))
            throw ApiException.rule("PO start date outside PO period.", Map.of(req.poStartDate() != null ? "poStartDate" : "hireDate",
                    "Starts after PO " + po.getPoNumber() + " ends (" + po.getEndDate() + ")."));

        Employee e = new Employee(code);
        apply(e, req.fullName(), req.email(), req.phone(), req.role(), req.hireDate(), req.monthlySalary(),
                req.skills(), req.experienceYears());
        e.setStatus(EmployeeStatus.HIRED);
        employees.saveAndFlush(e);

        assignments.save(new PoAssignment(e, lineItem, poStart, rate));
        if (vacancy != null) vacancy.fill(e, poStart);
        audit.record("EMPLOYEE_ONBOARDED", "Employee", e.getId(), code, e.getFullName() + " → " + po.getPoNumber() + " / line "
                + lineItem.getLineNumber() + " from " + poStart + (vacancy != null ? " (fills vacancy #" + vacancy.getId() + ")" : ""));
        audit.record("EMPLOYEE_ASSIGNED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + lineItem.getLineNumber(),
                code + " " + e.getFullName() + " billed from " + poStart + (vacancy != null ? ", fills vacancy #" + vacancy.getId() : ""));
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
        assignments.deleteAll(assignments.findByEmployeeIdOrderByStartDateDesc(id));
        employees.delete(e);
        employees.flush();
        audit.record("EMPLOYEE_DELETED", "Employee", id, e.getEmployeeId(),
                e.getFullName() + " (" + e.getStatus() + ")" + (notes.isEmpty() ? "" : "; " + String.join(", ", notes)));
    }

    @Transactional
    public EmployeeDetail update(Long id, UpdateEmployeeRequest req) {
        Employee e = find(id);
        UniquenessResult u = checkUnique(null, req.email(), req.phone(), id);
        if (!u.available()) throw ApiException.conflict("Duplicate employee data detected.", u.conflicts());
        if (e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(req.hireDate()))
            throw ApiException.rule("Invalid hire date.", Map.of("hireDate", "Hire date cannot be after the last working day."));

        LocalDate oldHire = e.getHireDate();
        apply(e, req.fullName(), req.email(), req.phone(), req.role(), req.hireDate(), req.monthlySalary(),
                req.skills(), req.experienceYears());
        // Keep the first assignment aligned with a corrected hire date.
        if (!oldHire.equals(req.hireDate())) {
            assignments.findByEmployeeIdOrderByStartDateDesc(id).stream()
                    .filter(a -> a.getStartDate().equals(oldHire)).findFirst()
                    .ifPresent(a -> a.setStartDate(req.hireDate()));
        }
        audit.record("EMPLOYEE_UPDATED", "Employee", id, e.getEmployeeId(), e.getFullName());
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
        List<VacantPosition> openFromThisEmployee = vacancies.findByVacatedByIdAndStatus(e.getId(), VacancyStatus.OPEN);

        if (lwd == null) {
            e.setLastWorkingDay(null);
            e.setReplacementRequested(null);
            if (e.getStatus() == EmployeeStatus.RESIGNING) {
                e.setStatus(EmployeeStatus.HIRED);
                messages.add("Last working day removed - " + e.getEmployeeId() + " is back to HIRED.");
            }
            for (VacantPosition v : openFromThisEmployee) {
                v.setStatus(VacancyStatus.CANCELLED);
                messages.add("Replacement vacancy #" + v.getId() + " cancelled.");
            }
            audit.record("LWD_REMOVED", "Employee", id, e.getEmployeeId(), String.join(" ", messages));
            return new LifecycleChange(detail(e), null, messages);
        }

        if (lwd.isBefore(e.getHireDate()))
            throw ApiException.rule("Invalid last working day.", Map.of("lastWorkingDay", "Last working day cannot be before the hire date (" + e.getHireDate() + ")."));

        PoAssignment active = assignments.findFirstByEmployeeIdAndActiveTrue(e.getId()).orElse(null);
        EmployeeStatus before = e.getStatus();
        e.setLastWorkingDay(lwd);
        e.setStatus(EmployeeStatus.RESIGNING);
        if (before != EmployeeStatus.RESIGNING)
            messages.add("Status changed " + before + " -> RESIGNING (last working day " + lwd + ").");
        else
            messages.add("Last working day updated to " + lwd + ".");

        if (Boolean.TRUE.equals(req.requireReplacement())) {
            e.setReplacementRequested(true);
            if (openFromThisEmployee.isEmpty()) {
                if (active == null)
                    throw ApiException.rule("No active PO allocation to back-fill.", Map.of("lastWorkingDay",
                            e.getEmployeeId() + " has no active PO line item, so no vacancy can be created."));
                created = vacancies.save(new VacantPosition(active.getLineItem(), active.getMonthlyRate(), e.getRole(), e, lwd.plusDays(1)));
                PurchaseOrder po = active.getLineItem().getPurchaseOrder();
                messages.add("Vacant position created on " + po.getPoNumber() + " / line " + active.getLineItem().getLineNumber()
                        + " (available from " + lwd.plusDays(1) + ").");
            } else {
                openFromThisEmployee.forEach(v -> v.setAvailableFrom(lwd.plusDays(1)));
            }
        } else if (Boolean.FALSE.equals(req.requireReplacement())) {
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
        return new LifecycleChange(detail(e), DtoMapper.vacancy(created), messages);
    }

    /** Move an employee to another PO line item; the previous allocation goes to PO history. */
    @Transactional
    public EmployeeDetail transfer(Long id, TransferRequest req) {
        Employee e = find(id);
        if (e.getStatus() == EmployeeStatus.RESIGNED) throw ApiException.rule("Resigned employees cannot be transferred.");
        PoAssignment current = assignments.findFirstByEmployeeIdAndActiveTrue(id).orElse(null);
        PoLineItem target = poService.findLineItem(req.lineItemId());
        if (current != null && current.getLineItem().getId().equals(target.getId()))
            throw ApiException.rule("Already on this line item.", Map.of("lineItemId", "Employee is already assigned to this line item."));
        if (target.getPurchaseOrder().getStatus() != PoStatus.ACTIVE)
            throw ApiException.rule("Target PO is closed.", Map.of("lineItemId", "Target PO is closed."));
        if (PurchaseOrderService.available(target, poService.slotUsage()) <= 0)
            throw ApiException.rule("Target line item is full.", Map.of("lineItemId", "No free slot on the target line item."));
        if (current != null) {
            if (!req.effectiveDate().isAfter(current.getStartDate()))
                throw ApiException.rule("Invalid effective date.", Map.of("effectiveDate", "Must be after the current assignment start (" + current.getStartDate() + ")."));
            current.close(req.effectiveDate().minusDays(1), "TRANSFERRED");
        } else if (req.effectiveDate().isBefore(e.getHireDate())) {
            throw ApiException.rule("Invalid start date.", Map.of("effectiveDate", "Can't be before the hire date (" + e.getHireDate() + ")."));
        }
        if (req.effectiveDate().isAfter(target.getPurchaseOrder().getEndDate()))
            throw ApiException.rule("Start date outside PO period.", Map.of("effectiveDate",
                    "PO " + target.getPurchaseOrder().getPoNumber() + " ends on " + target.getPurchaseOrder().getEndDate() + "."));
        assignments.save(new PoAssignment(e, target, req.effectiveDate(), target.getMonthlyRate()));
        assignments.flush();
        audit.record("EMPLOYEE_TRANSFERRED", "Employee", id, e.getEmployeeId(), "→ " + target.getPurchaseOrder().getPoNumber()
                + " / line " + target.getLineNumber() + " from " + req.effectiveDate());
        PurchaseOrder to = target.getPurchaseOrder();
        audit.record("EMPLOYEE_ASSIGNED", "PurchaseOrder", to.getId(), to.getPoNumber() + " / line " + target.getLineNumber(),
                e.getEmployeeId() + " " + e.getFullName() + " transferred in from " + req.effectiveDate());
        if (current != null) {
            PurchaseOrder from = current.getLineItem().getPurchaseOrder();
            audit.record("EMPLOYEE_RELEASED", "PurchaseOrder", from.getId(), from.getPoNumber() + " / line " + current.getLineItem().getLineNumber(),
                    e.getEmployeeId() + " " + e.getFullName() + " transferred out after " + req.effectiveDate().minusDays(1));
        }
        return detail(e);
    }

    // ================================================================== vacancies

    @Transactional(readOnly = true)
    public List<VacancyDto> listVacancies(String status) {
        return vacancies.findAllWithDetails().stream()
                .filter(v -> status == null || status.isBlank() || v.getStatus().name().equalsIgnoreCase(status))
                .map(DtoMapper::vacancy).toList();
    }

    @Transactional
    public VacancyDto cancelVacancy(Long id) {
        VacantPosition v = vacancies.findById(id).orElseThrow(() -> ApiException.notFound("Vacancy " + id + " not found."));
        if (v.getStatus() != VacancyStatus.OPEN) throw ApiException.rule("Only open vacancies can be cancelled.");
        v.setStatus(VacancyStatus.CANCELLED);
        if (v.getVacatedBy() != null) v.getVacatedBy().setReplacementRequested(false);
        audit.record("VACANCY_CANCELLED", "PurchaseOrder", v.getLineItem().getPurchaseOrder().getId(), "vacancy #" + v.getId(), v.getLineItem().getPurchaseOrder().getPoNumber()
                + " / line " + v.getLineItem().getLineNumber());
        return DtoMapper.vacancy(v);
    }

    // ================================================================== helpers

    private Employee find(Long id) {
        return employees.findById(id).orElseThrow(() -> ApiException.notFound("Employee " + id + " not found."));
    }

    private EmployeeDetail detail(Employee e) {
        List<PoAssignment> list = assignments.findByEmployeeIdOrderByStartDateDesc(e.getId());
        List<VacantPosition> created = vacancies.findAllWithDetails().stream()
                .filter(v -> v.getVacatedBy() != null && v.getVacatedBy().getId().equals(e.getId())).toList();
        return DtoMapper.detail(e, list, created);
    }

    private static void apply(Employee e, String name, String email, String phone, String role, LocalDate hire,
                              java.math.BigDecimal salary, String skills, Integer exp) {
        e.setFullName(name.trim());
        e.setEmail(email.trim());
        e.setEmailNormalized(Normalizer.email(email));
        e.setPhone(phone.trim());
        e.setPhoneNormalized(Normalizer.phone(phone));
        e.setRole(role.trim());
        e.setHireDate(hire);
        e.setMonthlySalary(salary);
        e.setSkills(skills);
        e.setExperienceYears(exp);
    }

    private static String who(Employee e) {
        return e.getFullName() + " (" + e.getStatus().name().charAt(0) + e.getStatus().name().substring(1).toLowerCase() + ")";
    }

    private static boolean contains(String hay, String needle) {
        return hay != null && hay.toLowerCase(Locale.ROOT).contains(needle);
    }
}
