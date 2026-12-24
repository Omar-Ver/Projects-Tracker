package com.poms.web;

import com.poms.service.EmployeeService;
import com.poms.service.ResumeParserService;
import com.poms.web.dto.EmployeeDtos.*;
import com.poms.web.dto.SystemDtos.ParsedResume;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.time.LocalDate;
import java.util.List;

@RestController
@RequestMapping("/api")
@Tag(name = "Employees & Vacancies", description = "Onboarding, directory, resignation lifecycle and backfill")
public class EmployeeController {

    private final EmployeeService service;
    private final ResumeParserService resumes;
    private final com.poms.service.EmployeeFieldUpdates fieldUpdates;
    private final com.poms.service.WaitingForPoService waitingForPo;
    private final com.poms.service.TalentService talent;

    public EmployeeController(EmployeeService service, ResumeParserService resumes, com.poms.service.EmployeeFieldUpdates fieldUpdates,
                              com.poms.service.WaitingForPoService waitingForPo, com.poms.service.TalentService talent) {
        this.talent = talent;
        this.waitingForPo = waitingForPo;
        this.service = service; this.resumes = resumes; this.fieldUpdates = fieldUpdates;
    }

    @GetMapping("/employees/{id}/field-updates")
    @Operation(summary = "When each profile field was last changed and by whom (fields never changed are not listed)")
    public List<com.poms.service.EmployeeFieldUpdates.FieldUpdate> fieldUpdates(@PathVariable Long id) {
        // feeds the "Profile updates" card and the "updated by" tags; each is a permission of its own
        if (!com.poms.security.Access.can(com.poms.domain.Permission.SEE_PROFILE_UPDATES) && !com.poms.security.Access.can(com.poms.domain.Permission.SEE_UPDATE_TAGS))
            return List.of();
        return fieldUpdates.forEmployee(id);
    }

    @GetMapping("/employees/month-events")
    @Operation(summary = "What happened to whom in one month (YYYY-MM): joined, waiting to join at its end, resigned, left, dropped the offer")
    public List<EmployeeService.MonthEvents> monthEvents(@RequestParam String month) {
        java.time.YearMonth m;
        try { m = java.time.YearMonth.parse(month); } catch (java.time.format.DateTimeParseException ex) {
            throw com.poms.common.ApiException.rule("Choose a month.", java.util.Map.of("month", "Use the format YYYY-MM."));
        }
        return service.monthEvents(m);
    }

    @GetMapping("/employees")
    @Operation(summary = "Employee directory (search by ID, name, email, phone, role, PO, project)")
    public List<EmployeeSummary> list(@RequestParam(required = false) String q, @RequestParam(required = false) String status,
                                      @RequestParam(required = false) String field) {
        return service.list(q, status, field);
    }

    @GetMapping("/employees/{id}")
    @Operation(summary = "Full profile with current PO and PO history log")
    public EmployeeDetail get(@PathVariable Long id) { return service.get(id); }

    @GetMapping("/employees/next-id")
    @Operation(summary = "Next auto-generated Employee ID (EMP-XXXX)")
    public NextIdResponse nextId() { return service.nextEmployeeId(); }

    @GetMapping("/employees/check-unique")
    @Operation(summary = "Real-time duplicate check for Employee ID, email and phone (normalized)")
    public UniquenessResult checkUnique(@RequestParam(required = false) String employeeId,
                                        @RequestParam(required = false) String email,
                                        @RequestParam(required = false) String phone,
                                        @RequestParam(required = false) Long excludeId) {
        return service.checkUnique(employeeId, email, phone, excludeId);
    }

    @PostMapping("/employees")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Onboard a candidate (PO line item or open vacancy is mandatory)")
    public EmployeeDetail create(@Valid @RequestBody CreateEmployeeRequest req) { return talent.hire(req); }

    public record HireDateRequest(LocalDate hireDate) {}

    @PutMapping("/employees/{id}/hire-date")
    @Operation(summary = "Set the hiring date of a position filled before it was known (puts them on the PO line from that day)")
    public EmployeeDetail setHireDate(@PathVariable Long id, @RequestBody HireDateRequest req) { return service.setHireDate(id, req.hireDate()); }

    @PutMapping("/employees/{id}")
    @Operation(summary = "Update personal / financial details")
    public EmployeeDetail update(@PathVariable Long id, @Valid @RequestBody UpdateEmployeeRequest req) {
        return service.update(id, req);
    }

    @DeleteMapping("/employees/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Permanently delete an employee entered by mistake (refused once they are on an issued invoice)")
    public void delete(@PathVariable Long id) { service.delete(id); }

    @GetMapping("/employees/replacement-candidates")
    @Operation(summary = "People a hire can replace: working on the given line, or leaving / gone in the last year and not replaced yet")
    public List<ReplacementCandidate> replacementCandidates(@RequestParam(required = false) Long lineItemId,
                                                            @RequestParam(required = false) Long forEmployee) {
        return service.replacementCandidates(lineItemId, forEmployee);
    }

    @PutMapping("/employees/{id}/replaces")
    @Operation(summary = "Record who this person replaces (closes the leaver's open replacement vacancy); leaverId null removes it")
    public EmployeeDetail replaces(@PathVariable Long id, @RequestBody ReplacesRequest req) { return service.setReplaces(id, req); }

    @PostMapping("/employees/{id}/replacement-position")
    @Operation(summary = "From a candidate's profile: open the leaver's exact position for them (RESERVE) or also place them on it (PLACE)")
    public LifecycleChange replacementPosition(@PathVariable Long id, @Valid @RequestBody ReplacementPositionRequest req) {
        return service.requestReplacementPosition(id, req);
    }

    @PostMapping("/employees/{id}/replacement-vacancy")
    @Operation(summary = "Open a vacancy to replace this person (resigning or left): their PO line and project unless others are given")
    public LifecycleChange replacementVacancy(@PathVariable Long id, @RequestBody ReplacementVacancyRequest req) {
        return service.openReplacementVacancy(id, req);
    }

    @PostMapping("/employees/{id}/past-assignments")
    @Operation(summary = "Add past PO work that wasn't recorded at the time (PO line + period)")
    public EmployeeDetail addPast(@PathVariable Long id, @Valid @RequestBody PastAssignmentRequest req) { return service.addPastAssignment(id, req); }

    @PutMapping("/employees/{id}/assignments/{assignmentId}")
    @Operation(summary = "Fix a PO entry made by mistake: PO line, period and rate (ended entries), or the line / open position and start of the current one")
    public EmployeeDetail updateHistory(@PathVariable Long id, @PathVariable Long assignmentId, @Valid @RequestBody HistoryEntryRequest req) {
        return service.updateHistoryEntry(id, assignmentId, req);
    }

    @DeleteMapping("/employees/{id}/past-assignments/{assignmentId}")
    @Operation(summary = "Remove a PO entry made by mistake (not once invoiced). extendCurrent: their current line then starts when the removed one did. current: the entry is their current line; they then wait for a PO")
    public EmployeeDetail removePast(@PathVariable Long id, @PathVariable Long assignmentId, @RequestParam(defaultValue = "false") boolean extendCurrent,
                                     @RequestParam(defaultValue = "false") boolean current) {
        return current ? service.removeCurrentAssignment(id, assignmentId) : service.removePastAssignment(id, assignmentId, extendCurrent);
    }

    @PutMapping("/employees/{id}/last-working-day")
    @Operation(summary = "Set / change / remove the Last Working Day, optionally requesting a replacement")
    public LifecycleChange setLastWorkingDay(@PathVariable Long id, @RequestBody LastWorkingDayRequest req) {
        return service.setLastWorkingDay(id, req);
    }

    @PutMapping("/employees/{id}/withdraw-resignation")
    @Operation(summary = "Not leaving after all: back to Hired (Resigned people, administrators only, also go back on their PO line)")
    public LifecycleChange withdrawResignation(@PathVariable Long id) { return service.withdrawResignation(id); }

    @PostMapping("/employees/{id}/drop")
    @Operation(summary = "A candidate waiting to join dropped the offer: Dropped with the reason; the position they filled opens again, replacing them")
    public LifecycleChange drop(@PathVariable Long id, @Valid @RequestBody com.poms.web.dto.EmployeeDtos.DropRequest req) { return service.drop(id, req); }

    @PutMapping("/employees/{id}/resign")
    @Operation(summary = "Mark as resigned before the last working day is known (Resigning; reminded until the LWD is set)")
    public LifecycleChange resign(@PathVariable Long id, @Valid @RequestBody ResignRequest req) { return service.resign(id, req); }

    public record WorkEmailRequest(String workEmail) {}

    @PutMapping("/employees/{id}/work-email")
    @Operation(summary = "Set, change or remove (blank) the company e-mail")
    public EmployeeDetail setWorkEmail(@PathVariable Long id, @RequestBody WorkEmailRequest req) { return service.setWorkEmail(id, req.workEmail()); }

    @PutMapping("/employees/{id}/confirm-employee-id")
    @Operation(summary = "Keep the current (system-made) Employee ID as the real one")
    public EmployeeDetail confirmEmployeeId(@PathVariable Long id) { return service.confirmEmployeeId(id); }

    @PostMapping("/employees/{id}/transfer")
    @Operation(summary = "Move an employee to another PO line item (previous one goes to PO history)")
    public EmployeeDetail transfer(@PathVariable Long id, @Valid @RequestBody TransferRequest req) {
        return service.transfer(id, req);
    }

    @GetMapping("/vacancies")
    @Operation(summary = "Vacant positions (filter by status OPEN / FILLED / CANCELLED)")
    public List<VacancyDto> vacancies(@RequestParam(required = false) String status) { return service.listVacancies(status); }

    @PostMapping("/vacancies/{id}/cancel")
    @Operation(summary = "Cancel an open vacancy (a reason is required)")
    public VacancyDto cancelVacancy(@PathVariable Long id, @Valid @RequestBody VacancyCancelRequest req) { return service.cancelVacancy(id, req.reason()); }

    @DeleteMapping("/vacancies/{id}")
    @ResponseStatus(org.springframework.http.HttpStatus.NO_CONTENT)
    @Operation(summary = "Permanently delete an open or on-hold position")
    public void deleteVacancy(@PathVariable Long id) { service.deleteVacancy(id); }

    @PutMapping("/vacancies/{id}/links")
    @Operation(summary = "Set who a vacancy replaces and who filled it (filling closes it and links both people)")
    public VacancyDto vacancyLinks(@PathVariable Long id, @RequestBody VacancyLinksRequest req) { return service.editVacancyLinks(id, req); }

    @PostMapping("/vacancies/{id}/hold")
    @Operation(summary = "Put an open vacancy on hold (the reason is optional)")
    public VacancyDto holdVacancy(@PathVariable Long id, @RequestBody(required = false) VacancyHoldRequest req) { return service.holdVacancy(id, req == null ? null : req.reason()); }

    @PutMapping("/vacancies/{id}")
    @Operation(summary = "Change the details of an open or on-hold position: title, team, project, available from, budget, notes")
    public VacancyDto vacancyDetails(@PathVariable Long id, @Valid @RequestBody VacancyDetailsRequest req) { return service.updateVacancyDetails(id, req); }

    @PutMapping("/vacancies/{id}/temporary-price")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Set or clear the temporary unit price of someone working without a PO (shown on the invoice draft, never invoiced)")
    public void temporaryPrice(@PathVariable Long id, @Valid @RequestBody TemporaryPriceRequest req) { waitingForPo.setPrice(id, req.monthlyRate()); }

    @PutMapping("/vacancies/{id}/budget")
    @Operation(summary = "Set the budget of an open position, also before its PO arrives")
    public VacancyDto vacancyBudget(@PathVariable Long id, @Valid @RequestBody com.poms.web.dto.EmployeeDtos.VacancyBudgetRequest req) { return service.setVacancyBudget(id, req.positionBudget()); }

    @PutMapping("/vacancies/{id}/team")
    @Operation(summary = "Set or clear the team of a vacant position")
    public VacancyDto vacancyTeam(@PathVariable Long id, @Valid @RequestBody VacancyTeamRequest req) { return service.setVacancyTeam(id, req.team()); }

    @GetMapping("/teams")
    @Operation(summary = "Team names in use (people and vacant positions)")
    public List<String> teams() { return service.teams(); }

    @PostMapping("/vacancies/{id}/resume")
    @Operation(summary = "Take a vacancy off hold (open again)")
    public VacancyDto resumeVacancy(@PathVariable Long id) { return service.resumeVacancy(id); }

    @PostMapping(value = "/resumes/parse", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Parse a PDF / DOCX / TXT resume and pre-check duplicates")
    public ParsedResume parseResume(@RequestParam("file") MultipartFile file) { return resumes.parse(file); }
}
