package com.poms.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.poms.common.ApiException;
import com.poms.domain.Employee;
import com.poms.domain.EmployeeStatus;
import com.poms.domain.Permission;
import com.poms.domain.RehireApproval;
import com.poms.repository.EmployeeRepository;
import com.poms.repository.RehireApprovalRepository;
import com.poms.security.Access;
import com.poms.service.RehireService.RehireRequest;
import com.poms.web.dto.EmployeeDtos.EmployeeDetail;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;

/**
 * The blacklist: people (candidates and former employees) who can't be added again or re-hired without approval.
 * A re-hire of a blacklisted person, or an Add candidate whose phone / e-mail matched one, becomes a request that
 * someone with "Approve blacklisted re-hires" approves (it is then carried out) or declines; the requester is told.
 */
@Service
public class BlacklistService {
    /** A request as the screens show it. */
    public record ApprovalDto(Long id, Long employeePk, String employeeId, String fullName, String blacklistReason,
                              String source, String summary, String status, String requestedBy, Instant requestedAt,
                              String decidedBy, Instant decidedAt, String decisionNote, boolean mine, boolean canDecide) {}

    /** Sent from the Re-hire dialog (source REHIRE) or from Add candidate (source ADD). */
    public record ApprovalRequest(Long employeePk, String source, RehireRequest rehire, String summary) {}

    /** Requests decided more than this long ago are no longer announced to the requester. */
    static final int DECISION_DAYS = 30;
    public static final String DECISION_KIND = "REHIRE_DECISION";

    private final EmployeeRepository employees;
    private final RehireApprovalRepository approvals;
    private final RehireService rehire;
    private final ClockService clock;
    private final AuditService audit;
    private final ObjectMapper json;

    public BlacklistService(EmployeeRepository employees, RehireApprovalRepository approvals, RehireService rehire,
                            ClockService clock, AuditService audit, ObjectMapper json) {
        this.employees = employees; this.approvals = approvals; this.rehire = rehire; this.clock = clock; this.audit = audit; this.json = json;
    }

    /** Who may see why someone is blacklisted. */
    public static boolean seesReason() {
        return Access.can(Permission.BLACKLIST) || Access.can(Permission.BLACKLIST_APPROVE);
    }

    private static boolean approver() { return Access.can(Permission.BLACKLIST_APPROVE); }

    private Employee find(Long id) {
        return employees.findById(id).orElseThrow(() -> ApiException.notFound("Employee " + id + " not found."));
    }

    @Transactional
    public void blacklist(Long id, String reason) {
        Employee e = find(id);
        if (reason == null || reason.isBlank()) throw ApiException.rule("Give the reason.", Map.of("reason", "Say why they are blacklisted."));
        if (e.isBlacklisted()) throw ApiException.rule(e.getFullName() + " is already blacklisted.");
        e.blacklist(reason.trim(), AuditService.currentUser(), clock.today());
        audit.record("EMPLOYEE_BLACKLISTED", "Employee", e.getId(), e.getEmployeeId(), e.getFullName() + " blacklisted: " + reason.trim());
    }

    @Transactional
    public void unblacklist(Long id) {
        Employee e = find(id);
        if (!e.isBlacklisted()) throw ApiException.rule(e.getFullName() + " is not blacklisted.");
        e.clearBlacklist();
        // nothing left to approve
        approvals.findFirstByEmployeeIdAndStatus(id, RehireApproval.Status.PENDING)
                .ifPresent(a -> a.decide(RehireApproval.Status.WITHDRAWN, AuditService.currentUser(), "Taken off the blacklist"));
        audit.record("EMPLOYEE_UNBLACKLISTED", "Employee", e.getId(), e.getEmployeeId(), e.getFullName() + " taken off the blacklist");
    }

    /** Send a re-hire of a blacklisted person for approval. One open request per person. */
    @Transactional
    public ApprovalDto request(ApprovalRequest req) {
        if (req.employeePk() == null || req.rehire() == null) throw ApiException.rule("Say who is re-hired and the details.");
        if (req.rehire().hireDate() == null) throw ApiException.rule("The new hire date is required.", Map.of("hireDate", "The new hire date is required."));
        Employee e = find(req.employeePk());
        if (!e.isBlacklisted()) throw ApiException.rule(e.getFullName() + " is not blacklisted: re-hire them directly.");
        if (e.getStatus() != EmployeeStatus.RESIGNED)
            throw ApiException.rule(e.getFullName() + " hasn't left.", Map.of("blacklisted", e.getFullName() + " (" + e.getEmployeeId()
                    + ") is still working: only someone who has left can be re-hired."));
        approvals.findFirstByEmployeeIdAndStatus(e.getId(), RehireApproval.Status.PENDING).ifPresent(a -> {
            throw ApiException.conflict("Already waiting for approval.", Map.of("blacklisted", "A request to re-hire " + e.getFullName()
                    + " sent by " + a.getRequestedBy() + " is already waiting for approval."));
        });
        // figures the requester may not see are not theirs to set
        RehireRequest r = req.rehire();
        if (!Access.seesSalary() || !Access.seesBudget())
            r = new RehireRequest(r.hireDate(), r.employeeId(), r.role(), Access.seesSalary() ? r.monthlySalary() : null,
                    Access.seesBudget() ? r.positionBudget() : null, r.team(), r.lineItemId(), r.vacancyId(), r.projectId(), r.note(),
                    r.replacesEmployeeId(), r.replacedLastWorkingDay());
        String source = "ADD".equalsIgnoreCase(req.source()) ? "ADD" : "REHIRE";
        String summary = req.summary() == null || req.summary().isBlank() ? "Re-hire from " + r.hireDate() : req.summary().trim();
        if (summary.length() > 500) summary = summary.substring(0, 500);
        String payload;
        try { payload = json.writeValueAsString(r); }
        catch (Exception ex) { throw ApiException.rule("Could not read the re-hire details."); }
        RehireApproval a = approvals.save(new RehireApproval(e, source, payload, summary, AuditService.currentUser()));
        audit.record("REHIRE_APPROVAL_REQUESTED", "Employee", e.getId(), e.getEmployeeId(), "Re-hiring blacklisted " + e.getFullName()
                + " sent for approval" + ("ADD".equals(source) ? " (their phone / e-mail matched on Add candidate)" : "") + ": " + summary);
        return dto(a);
    }

    /** Approve: the re-hire is carried out now; if it can't be (e.g. the position was filled meanwhile) nothing changes. */
    @Transactional
    public EmployeeDetail approve(Long requestId, String note) {
        RehireApproval a = pending(requestId);
        Employee e = a.getEmployee();
        RehireRequest r;
        try { r = json.readValue(a.getPayload(), RehireRequest.class); }
        catch (Exception ex) { throw ApiException.rule("The request's details can't be read; decline it and send a new one."); }
        EmployeeDetail out = rehire.rehire(e.getId(), r, true);   // throws (and rolls back) if it can't be done
        a.decide(RehireApproval.Status.APPROVED, AuditService.currentUser(), blankToNull(note));
        audit.record("REHIRE_APPROVED", "Employee", e.getId(), e.getEmployeeId(), "Re-hiring blacklisted " + e.getFullName()
                + " requested by " + a.getRequestedBy() + ", approved by " + AuditService.currentUser() + (blankToNull(note) == null ? "" : ": " + note.trim()));
        return out;
    }

    @Transactional
    public ApprovalDto decline(Long requestId, String note) {
        RehireApproval a = pending(requestId);
        if (note == null || note.isBlank()) throw ApiException.rule("Give the reason.", Map.of("note", "Say why it is declined; the requester sees it."));
        a.decide(RehireApproval.Status.DECLINED, AuditService.currentUser(), note.trim());
        Employee e = a.getEmployee();
        audit.record("REHIRE_DECLINED", "Employee", e.getId(), e.getEmployeeId(), "Re-hiring blacklisted " + e.getFullName()
                + " requested by " + a.getRequestedBy() + ", declined by " + AuditService.currentUser() + ": " + note.trim());
        return dto(a);
    }

    /** The requester (or an approver) takes back a request still waiting. */
    @Transactional
    public void withdraw(Long requestId) {
        RehireApproval a = approvals.findById(requestId).orElseThrow(() -> ApiException.notFound("Request " + requestId + " not found."));
        if (a.getStatus() != RehireApproval.Status.PENDING) throw ApiException.rule("This request was already " + a.getStatus().name().toLowerCase() + ".");
        if (!mine(a) && !approver())
            throw new ApiException(HttpStatus.FORBIDDEN, "Only who sent it can withdraw it.", null);
        a.decide(RehireApproval.Status.WITHDRAWN, AuditService.currentUser(), null);
        Employee e = a.getEmployee();
        audit.record("REHIRE_APPROVAL_WITHDRAWN", "Employee", e.getId(), e.getEmployeeId(), "Request to re-hire " + e.getFullName() + " withdrawn");
    }

    private RehireApproval pending(Long requestId) {
        RehireApproval a = approvals.findById(requestId).orElseThrow(() -> ApiException.notFound("Request " + requestId + " not found."));
        if (a.getStatus() != RehireApproval.Status.PENDING)
            throw ApiException.rule("This request was already " + a.getStatus().name().toLowerCase() + (a.getDecidedBy() == null ? "." : " by " + a.getDecidedBy() + "."));
        return a;
    }

    @Transactional(readOnly = true)
    public List<ApprovalDto> forEmployee(Long employeeId) {
        return approvals.findByEmployeeIdWithEmployee(employeeId).stream().map(this::dto).toList();
    }

    /** Requests waiting for a decision (for approvers). */
    @Transactional(readOnly = true)
    public List<ApprovalDto> pendingList() {
        if (!approver()) return List.of();
        return approvals.findByStatusWithEmployee(RehireApproval.Status.PENDING).stream().map(this::dto).toList();
    }

    /** The signed-in user's requests decided in the last DECISION_DAYS days, except those already read. */
    @Transactional(readOnly = true)
    public List<ApprovalDto> decisionsFor(String username, java.util.Set<String> read) {
        if (username == null) return List.of();
        List<ApprovalDto> out = new ArrayList<>();
        for (RehireApproval a : approvals.findDecidedFor(username, Instant.now().minus(DECISION_DAYS, ChronoUnit.DAYS)))
            if (!read.contains(String.valueOf(a.getId()))) out.add(dto(a));
        return out;
    }

    private boolean mine(RehireApproval a) {
        String me = AuditService.currentUser();
        return me != null && me.equalsIgnoreCase(a.getRequestedBy());
    }

    private ApprovalDto dto(RehireApproval a) {
        Employee e = a.getEmployee();
        return new ApprovalDto(a.getId(), e.getId(), e.getEmployeeId(), e.getFullName(), seesReason() ? e.getBlacklistReason() : null,
                a.getSource(), a.getSummary(), a.getStatus().name(), a.getRequestedBy(), a.getRequestedAt(), a.getDecidedBy(),
                a.getDecidedAt(), a.getDecisionNote(), mine(a), approver() && a.getStatus() == RehireApproval.Status.PENDING);
    }

    private static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }

}
