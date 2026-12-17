package com.poms.web;

import com.poms.service.BlacklistService;
import com.poms.service.BlacklistService.ApprovalDto;
import com.poms.service.BlacklistService.ApprovalRequest;
import com.poms.web.dto.EmployeeDtos.EmployeeDetail;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import jakarta.validation.Valid;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api")
@Tag(name = "Blacklist")
public class BlacklistController {
    public record BlacklistRequest(@NotBlank(message = "Say why they are blacklisted") @Size(max = 500) String reason) {}
    public record DecisionRequest(@Size(max = 500) String note) {}

    private final BlacklistService service;

    public BlacklistController(BlacklistService service) { this.service = service; }

    @PutMapping("/employees/{id}/blacklist")
    @Operation(summary = "Blacklist someone: they can't be added again or re-hired without an approved request")
    public void blacklist(@PathVariable Long id, @Valid @RequestBody BlacklistRequest req) { service.blacklist(id, req.reason()); }

    @DeleteMapping("/employees/{id}/blacklist")
    @Operation(summary = "Take someone off the blacklist")
    public void unblacklist(@PathVariable Long id) { service.unblacklist(id); }

    @GetMapping("/employees/{id}/rehire-requests")
    @Operation(summary = "Requests to re-hire this (blacklisted) person, newest first")
    public List<ApprovalDto> forEmployee(@PathVariable Long id) { return service.forEmployee(id); }

    @PostMapping("/rehire-requests")
    @Operation(summary = "Send the re-hire of a blacklisted person for approval")
    public ApprovalDto request(@RequestBody ApprovalRequest req) { return service.request(req); }

    @GetMapping("/rehire-requests")
    @Operation(summary = "Requests waiting for approval (for approvers)")
    public List<ApprovalDto> pending() { return service.pendingList(); }

    @PostMapping("/rehire-requests/{id}/approve")
    @Operation(summary = "Approve: the re-hire is carried out now")
    public EmployeeDetail approve(@PathVariable Long id, @Valid @RequestBody(required = false) DecisionRequest req) {
        return service.approve(id, req == null ? null : req.note());
    }

    @PostMapping("/rehire-requests/{id}/decline")
    @Operation(summary = "Decline (reason required); the requester is told")
    public ApprovalDto decline(@PathVariable Long id, @Valid @RequestBody DecisionRequest req) { return service.decline(id, req.note()); }

    @DeleteMapping("/rehire-requests/{id}")
    @Operation(summary = "Withdraw a request still waiting")
    public void withdraw(@PathVariable Long id) { service.withdraw(id); }
}
