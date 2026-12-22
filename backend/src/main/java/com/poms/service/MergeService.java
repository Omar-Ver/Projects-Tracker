package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import jakarta.persistence.EntityManager;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;

/**
 * Merges two purchase orders or two employee records into the one the user keeps. Everything attached to the
 * removed record moves over; the removed record is then deleted. A record that appears on an issued invoice can't
 * be the one removed: issued invoices never change, so they must keep pointing at a record that exists.
 */
@Service
public class MergeService {

    @org.springframework.beans.factory.annotation.Autowired private com.poms.security.ClientVisibility visibility;

    public record MergeResult(Long keptId, String kept, String removed, List<String> details) {}

    private final PurchaseOrderRepository orders;
    private final ProjectRepository projects;
    private final PoLineItemRepository lines;
    private final EmployeeRepository employees;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final EmployeeRewardRepository rewards;
    @org.springframework.beans.factory.annotation.Autowired private com.poms.repository.EmployeeNoteRepository employeeNotes;
    private final SalaryChangeRepository salaryChanges;
    private final InvoiceRepository invoices;
    private final AuditService audit;
    private final EntityManager em;
    private final com.poms.repository.CostSplitRepository costSplits;

    public MergeService(PurchaseOrderRepository orders, ProjectRepository projects, PoLineItemRepository lines, EmployeeRepository employees,
                        PoAssignmentRepository assignments, VacantPositionRepository vacancies, EmployeeRewardRepository rewards,
                        SalaryChangeRepository salaryChanges, InvoiceRepository invoices, AuditService audit, EntityManager em,
                        com.poms.repository.CostSplitRepository costSplits) {
        this.costSplits = costSplits;
        this.orders = orders; this.projects = projects; this.lines = lines; this.employees = employees; this.assignments = assignments;
        this.vacancies = vacancies; this.rewards = rewards; this.salaryChanges = salaryChanges; this.invoices = invoices;
        this.audit = audit; this.em = em;
    }

    // ================================================================== purchase orders

    /** Moves every line of PO {@code removeId} (with its people, vacancies and rewards) into PO {@code keepId}. */
    @Transactional
    public MergeResult mergeOrders(Long keepId, Long removeId) {
        if (keepId == null || removeId == null) throw ApiException.rule("Choose the PO to keep and the PO to merge into it.");
        if (keepId.equals(removeId)) throw ApiException.rule("Choose two different POs.");
        PurchaseOrder keep = order(keepId), gone = order(removeId);
        String keepNo = keep.getPoNumber(), goneNo = gone.getPoNumber();
        if (!ClientService.sameClient(keep.getProject(), gone.getProject()))
            throw ApiException.rule("Different clients.", Map.of("merge", goneNo + " belongs to " + java.util.Objects.toString(gone.getProject().getClientName(), "no client") + " and " + keepNo
                    + " to " + java.util.Objects.toString(keep.getProject().getClientName(), "no client") + ": POs of different clients can't be merged."));
        if (!keep.getCurrency().equalsIgnoreCase(gone.getCurrency()))
            throw ApiException.rule("Different currencies.", Map.of("merge", goneNo + " is in " + gone.getCurrency() + " and " + keepNo
                    + " in " + keep.getCurrency() + ": POs in different currencies can't be merged."));
        List<String> billed = invoices.findNumbersByPoNumber(goneNo);
        if (!billed.isEmpty())
            throw ApiException.rule("PO already invoiced.", Map.of("merge", goneNo + " is on issued invoice(s) " + String.join(", ", billed)
                    + ". Issued invoices never change, so keep " + goneNo + " and merge " + keepNo + " into it instead (or close it)."));

        List<String> details = new ArrayList<>();
        // 1. line numbers that clash get the next free number (multiples of 10 after the highest)
        Set<String> used = new HashSet<>();
        int max = 0;
        for (PoLineItem li : keep.getLineItems()) { used.add(li.getLineNumber()); max = Math.max(max, number(li.getLineNumber())); }
        for (PoLineItem li : gone.getLineItems()) max = Math.max(max, number(li.getLineNumber()));
        for (PoLineItem li : gone.getLineItems()) {
            if (!used.add(li.getLineNumber())) {
                max = (max / 10 + 1) * 10;
                details.add(goneNo + " line " + li.getLineNumber() + " becomes line " + max);
                li.setLineNumber(String.valueOf(max));
                used.add(li.getLineNumber());
            }
        }
        // 2. people and positions keep the project they work for when the projects differ
        if (!keep.getProject().getId().equals(gone.getProject().getId())) {
            int kept = 0;
            for (PoLineItem li : gone.getLineItems()) {
                for (PoAssignment a : assignments.findAllWithDetails())
                    if (a.getLineItem().getId().equals(li.getId()) && a.getProject() == null) { a.setProject(gone.getProject()); kept++; }
                for (VacantPosition v : vacancies.findByLineItemId(li.getId()))
                    if (v.getProject() == null) v.setProject(gone.getProject());
            }
            if (kept > 0) details.add(kept + " assignment(s) stay under project " + gone.getProject().getName());
        }
        int lineCount = gone.getLineItems().size();
        // 3. period covers both; active if either is
        LocalDate start = keep.getStartDate().isBefore(gone.getStartDate()) ? keep.getStartDate() : gone.getStartDate();
        LocalDate end = keep.getEndDate().isAfter(gone.getEndDate()) ? keep.getEndDate() : gone.getEndDate();
        if (!start.equals(keep.getStartDate()) || !end.equals(keep.getEndDate()))
            details.add("period " + keep.getStartDate() + " → " + keep.getEndDate() + " becomes " + start + " → " + end);
        keep.setStartDate(start);
        keep.setEndDate(end);
        if (gone.getStatus() == PoStatus.ACTIVE && keep.getStatus() != PoStatus.ACTIVE) { keep.setStatus(PoStatus.ACTIVE); details.add(keepNo + " re-opened"); }
        if (keep.getSpocName() == null && gone.getSpocName() != null) { keep.setSpocName(gone.getSpocName()); keep.setSpocEmail(gone.getSpocEmail()); }
        em.flush();

        // 4. re-parent the lines in one statement, then delete the emptied PO
        lines.moveLines(removeId, keepId);
        em.flush();
        em.clear();
        orders.delete(order(removeId));
        em.flush();
        keep = order(keepId);
        long months = PurchaseOrderService.poMonths(keep);
        for (PoLineItem li : keep.getLineItems()) li.setAllocatedAmount(PurchaseOrderService.lineBudget(li.getMonthlyRate(), li.getHeadcount(), months));
        details.add(0, lineCount + " line(s) moved from " + goneNo);
        audit.record("PO_MERGED", "PurchaseOrder", keepId, keepNo, goneNo + " merged into " + keepNo + ": " + String.join("; ", details));
        audit.record("PO_DELETED", "PurchaseOrder", removeId, goneNo, "merged into " + keepNo);
        return new MergeResult(keepId, keepNo, goneNo, details);
    }

    // ================================================================== projects

    /** Moves every PO, shared-PO allocation and open position of project {@code removeId} into {@code keepId}, then deletes it. */
    @Transactional
    public MergeResult mergeProjects(Long keepId, Long removeId) {
        if (keepId == null || removeId == null) throw ApiException.rule("Choose the project to keep and the project to merge into it.");
        if (keepId.equals(removeId)) throw ApiException.rule("Choose two different projects.");
        Project keep = projects.findById(keepId).orElseThrow(() -> ApiException.notFound("Project " + keepId + " not found."));
        Project gone = projects.findById(removeId).orElseThrow(() -> ApiException.notFound("Project " + removeId + " not found."));
        if (keep.getClient() != null && gone.getClient() != null && !keep.getClient().getId().equals(gone.getClient().getId()))
            throw ApiException.rule("Different clients.", Map.of("merge", gone.getName() + " belongs to " + gone.getClient().getName() + " and " + keep.getName()
                    + " to " + keep.getClient().getName() + ": projects of different clients can't be merged."));
        List<String> billed = com.poms.security.ClientVisibility.unrestricted(() -> invoices.findAll()).stream().filter(i -> removeId.equals(i.getProjectId())).map(Invoice::getInvoiceNumber).sorted().toList();
        if (!billed.isEmpty())
            throw ApiException.rule("Project already invoiced.", Map.of("merge", gone.getName() + " is on issued invoice(s) " + String.join(", ", billed)
                    + ". Issued invoices never change, so keep " + gone.getName() + " and merge " + keep.getName() + " into it instead."));

        List<String> details = new ArrayList<>();
        int pos = 0;
        for (PurchaseOrder po : orders.findAll()) if (po.getProject().getId().equals(removeId)) { po.setProject(keep); pos++; }
        if (pos > 0) details.add(pos + " PO(s) moved");
        int people = 0;
        for (PoAssignment a : assignments.findAllWithDetails()) {
            if (a.getProject() == null || !a.getProject().getId().equals(removeId)) continue;
            // on a PO that now belongs to the kept project the extra project link adds nothing
            a.setProject(a.getLineItem().getPurchaseOrder().getProject().getId().equals(keepId) ? null : keep);
            people++;
        }
        if (people > 0) details.add(people + " allocation(s) on shared POs moved");
        int open = 0;
        for (VacantPosition v : vacancies.findAllWithDetails())
            if (v.getProject() != null && v.getProject().getId().equals(removeId)) { v.setProject(keep); open++; }
        if (open > 0) details.add(open + " position(s) moved");
        if (keep.getClient() == null && gone.getClient() != null) { keep.setClient(gone.getClient()); details.add("client set to " + gone.getClient().getName()); }
        else if (keep.getClientName() == null && gone.getClientName() != null) { keep.setClientName(gone.getClientName()); details.add("client name filled in"); }
        if (gone.getDescription() != null && !gone.getDescription().isBlank()) {
            String d = (keep.getDescription() == null || keep.getDescription().isBlank() ? "" : keep.getDescription() + "\n") + "[from " + gone.getName() + "] " + gone.getDescription();
            keep.setDescription(d.length() > 1000 ? d.substring(0, 1000) : d);
        }
        em.flush();
        projects.delete(gone);
        em.flush();
        audit.record("PROJECT_MERGED", "Project", keepId, keep.getName(), gone.getName() + " merged in" + (details.isEmpty() ? "" : ": " + String.join("; ", details)));
        audit.record("PROJECT_DELETED", "Project", removeId, gone.getName(), "merged into " + keep.getName());
        return new MergeResult(keepId, keep.getName(), gone.getName(), details);
    }

    // ================================================================== employees

    /** Moves PO history, rewards, salary increases and vacancies of {@code removeId} into {@code keepId}, then deletes it. */
    @Transactional
    public MergeResult mergeEmployees(Long keepId, Long removeId) {
        if (keepId == null || removeId == null) throw ApiException.rule("Choose the record to keep and the one to merge into it.");
        if (keepId.equals(removeId)) throw ApiException.rule("Choose two different people.");
        Employee keep = employee(keepId), gone = employee(removeId);
        if (visibility.hasHiddenHistory(keepId) || visibility.hasHiddenHistory(removeId))
            throw ApiException.rule("Part of their history is at a client you don't have access to. Ask an administrator to merge them.");
        String keepCode = keep.getEmployeeId(), goneCode = gone.getEmployeeId();
        List<String> billed = invoices.findNumbersByEmployeeCode(goneCode);
        if (!billed.isEmpty())
            throw ApiException.rule("Already invoiced.", Map.of("merge", goneCode + " is billed on issued invoice(s) " + String.join(", ", billed)
                    + ". Keep " + goneCode + " and merge " + keepCode + " into it instead."));
        PoAssignment keepActive = assignments.findFirstByEmployeeIdAndActiveTrue(keepId).orElse(null);
        PoAssignment goneActive = assignments.findFirstByEmployeeIdAndActiveTrue(removeId).orElse(null);
        if (keepActive != null && goneActive != null)
            throw ApiException.rule("Both are on a PO.", Map.of("merge", "Both records have an active PO allocation (" + keepActive.getLineItem().getPurchaseOrder().getPoNumber()
                    + " and " + goneActive.getLineItem().getPurchaseOrder().getPoNumber() + "). End or re-allocate one of them first."));
        if (keep.getStatus() == EmployeeStatus.RESIGNED && gone.getStatus() != EmployeeStatus.RESIGNED)
            throw ApiException.rule("Keep the active record.", Map.of("merge", keepCode + " has resigned but " + goneCode
                    + " hasn't: keep " + goneCode + " and merge " + keepCode + " into it."));

        List<String> details = new ArrayList<>();
        int moved = 0;
        for (PoAssignment a : assignments.findByEmployeeIdOrderByStartDateDesc(removeId)) { a.setEmployee(keep); moved++; }
        if (moved > 0) details.add(moved + " PO assignment(s) moved");
        int n = 0;
        for (EmployeeReward r : rewards.findByEmployeeIdOrderByBillingYearDescBillingMonthDescIdDesc(removeId)) { r.setEmployee(keep); n++; }
        if (n > 0) details.add(n + " reward(s) moved");
        n = 0;
        for (com.poms.domain.EmployeeNote x : employeeNotes.findByEmployeeIdOrderByCreatedAtDescIdDesc(removeId)) { x.setEmployee(keep); n++; }
        if (n > 0) details.add(n + " note(s) moved");
        n = 0;
        for (CostSplit s : costSplits.findByEmployeeIdOrderByStartDateDescIdDesc(removeId)) { s.setEmployee(keep); n++; }
        if (n > 0) details.add(n + " cost split(s) moved");
        // one caliber CV per person: the kept record's CV wins
        em.createQuery("update EmployeeAttachment a set a.cv = false where a.employee.id = :removeId"
                        + " and exists (select b.id from EmployeeAttachment b where b.employee.id = :keepId and b.cv = true)")
                .setParameter("removeId", removeId).setParameter("keepId", keep.getId()).executeUpdate();
        n = em.createQuery("update EmployeeAttachment a set a.employee = :keep where a.employee.id = :removeId")
                .setParameter("keep", keep).setParameter("removeId", removeId).executeUpdate();
        if (n > 0) details.add(n + " file(s) moved");
        n = 0;
        for (SalaryChange c : salaryChanges.findByEmployeeIdOrderByEffectiveDateDescIdDesc(removeId)) { c.setEmployee(keep); n++; }
        if (n > 0) details.add(n + " salary increase(s) moved");
        n = em.createQuery("update EmploymentPeriod p set p.employee = :keep where p.employee.id = :rid")
                .setParameter("keep", keep).setParameter("rid", removeId).executeUpdate();
        if (n > 0) details.add(n + " earlier employment period(s) moved");
        n = 0;
        for (VacantPosition v : vacancies.findByVacatedById(removeId)) { v.setVacatedBy(keep); n++; }
        for (VacantPosition v : vacancies.findByFilledById(removeId)) { v.fillBy(keep); n++; }
        if (n > 0) details.add(n + " vacancy link(s) moved");
        // blacklisted on either record: the kept one stays blacklisted; requests to re-hire move with it
        if (gone.isBlacklisted() && !keep.isBlacklisted()) {
            keep.blacklist(gone.getBlacklistReason(), gone.getBlacklistedBy(), gone.getBlacklistedOn());
            details.add("blacklisted (from " + goneCode + ")");
        }
        // where they came from in the Talent Pool, their LinkedIn profile and picture
        em.createQuery("update TalentCandidate t set t.hiredEmployee = :keep where t.hiredEmployee.id = :rid")
                .setParameter("keep", keep).setParameter("rid", removeId).executeUpdate();
        if (keep.getLinkedin() == null && gone.getLinkedin() != null) { keep.setLinkedin(gone.getLinkedin()); details.add("LinkedIn profile filled in"); }
        if (keep.getPictureAt() == null && gone.getPictureAt() != null) {
            em.createQuery("update EmployeePicture p set p.id = :kid where p.id = :rid").setParameter("kid", keepId).setParameter("rid", removeId).executeUpdate();
            keep.setPictureAt(gone.getPictureAt());
            details.add("picture moved");
        }
        em.createQuery("update RehireApproval a set a.employee = :keep where a.employee.id = :rid")
                .setParameter("keep", keep).setParameter("rid", removeId).executeUpdate();

        // the active allocation came from the removed record: its working status comes with it
        if (goneActive != null) {
            keep.setStatus(gone.getStatus());
            keep.setLastWorkingDay(gone.getLastWorkingDay());
            keep.setReplacementRequested(gone.getReplacementRequested());
            details.add("status " + gone.getStatus() + " taken from " + goneCode);
        }
        // blank fields are filled from the removed record; unique email / phone are freed first
        String email = gone.getEmail(), emailN = gone.getEmailNormalized(), phone = gone.getPhone(), phoneN = gone.getPhoneNormalized();
        gone.setEmail(null); gone.setEmailNormalized(null); gone.setPhone(null); gone.setPhoneNormalized(null);
        em.flush();
        List<String> filled = new ArrayList<>();
        if (keep.getEmail() == null && email != null) { keep.setEmail(email); keep.setEmailNormalized(emailN); filled.add("email"); }
        String work = gone.getWorkEmail(), workN = gone.getWorkEmailNormalized();
        gone.setWorkEmail(null); gone.setWorkEmailNormalized(null);
        if (keep.getWorkEmail() == null && work != null) { keep.setWorkEmail(work); keep.setWorkEmailNormalized(workN); filled.add("work e-mail"); }
        if (keep.getPhone() == null && phone != null) { keep.setPhone(phone); keep.setPhoneNormalized(phoneN); filled.add("phone"); }
        if (keep.getShortName() == null && gone.getShortName() != null) { keep.setShortName(gone.getShortName()); filled.add("short name"); }
        if (keep.getTeam() == null && gone.getTeam() != null) { keep.setTeam(gone.getTeam()); filled.add("team"); }
        if (keep.getRecruiter() == null && gone.getRecruiter() != null) { keep.setRecruiter(gone.getRecruiter()); filled.add("recruiter"); }
        if (keep.getSeniority() == null && gone.getSeniority() != null) { keep.setSeniority(gone.getSeniority()); filled.add("seniority"); }
        if (keep.getNoticePeriod() == null && gone.getNoticePeriod() != null) { keep.setNoticePeriod(gone.getNoticePeriod()); filled.add("notice period"); }
        if (keep.getMonthlySalary() == null && gone.getMonthlySalary() != null) { keep.setMonthlySalary(gone.getMonthlySalary()); filled.add("salary"); }
        if (keep.getPositionBudget() == null && gone.getPositionBudget() != null) { keep.setPositionBudget(gone.getPositionBudget()); filled.add("position budget"); }
        if (keep.getSkills() == null && gone.getSkills() != null) { keep.setSkills(gone.getSkills()); filled.add("skills"); }
        if (keep.getExperienceYears() == null && gone.getExperienceYears() != null) { keep.setExperienceYears(gone.getExperienceYears()); filled.add("experience"); }
        if (keep.getContractEndDate() == null && gone.getContractEndDate() != null) { keep.setContractEndDate(gone.getContractEndDate()); filled.add("contract end"); }
        if (keep.getResignationReason() == null && gone.getResignationReason() != null) { keep.setResignationReason(gone.getResignationReason()); filled.add("resignation reason"); }
        if (keep.getResignedOn() == null && gone.getResignedOn() != null) { keep.setResignedOn(gone.getResignedOn()); filled.add("resignation date"); }
        if (gone.getNotes() != null && !gone.getNotes().isBlank()) {
            String merged = (keep.getNotes() == null ? "" : keep.getNotes() + "\n") + "[from " + goneCode + "] " + gone.getNotes();
            keep.setNotes(merged.length() > 2000 ? merged.substring(0, 2000) : merged);
            filled.add("notes");
        }
        if (gone.getHireDate() != null && (keep.getHireDate() == null || gone.getHireDate().isBefore(keep.getHireDate()))) {
            details.add("hire date " + keep.getHireDate() + " → " + gone.getHireDate());
            keep.setHireDate(gone.getHireDate());
        }
        if (!filled.isEmpty()) details.add("filled in: " + String.join(", ", filled));

        employees.delete(gone);
        em.flush();
        audit.record("EMPLOYEE_MERGED", "Employee", keepId, keepCode, goneCode + " " + gone.getFullName() + " merged in"
                + (details.isEmpty() ? "" : ": " + String.join("; ", details)));
        audit.record("EMPLOYEE_DELETED", "Employee", removeId, goneCode, "merged into " + keepCode);
        return new MergeResult(keepId, keepCode + " " + keep.getFullName(), goneCode + " " + gone.getFullName(), details);
    }

    // ================================================================== helpers

    private PurchaseOrder order(Long id) {
        return orders.findById(id).orElseThrow(() -> ApiException.notFound("Purchase order " + id + " not found."));
    }

    private Employee employee(Long id) {
        return employees.findById(id).orElseThrow(() -> ApiException.notFound("Employee " + id + " not found."));
    }

    private static int number(String lineNumber) {
        try { return Integer.parseInt(lineNumber.replaceAll("\\D", "")); } catch (NumberFormatException e) { return 0; }
    }

    static BigDecimal zeroIfNull(BigDecimal v) { return v == null ? BigDecimal.ZERO : v; }
}
