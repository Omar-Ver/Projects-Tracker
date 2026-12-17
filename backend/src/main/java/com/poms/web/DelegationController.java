package com.poms.web;

import com.poms.service.DelegationService;
import com.poms.service.DelegationService.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api")
@Tag(name = "Delegation", description = "Lend some of your permissions to another user for a period; they act on your behalf")
public class DelegationController {

    private final DelegationService service;

    public DelegationController(DelegationService service) { this.service = service; }

    @GetMapping("/me/delegations")
    @Operation(summary = "Delegations I gave and received, and whom I'm acting for")
    public MyDelegations mine(HttpServletRequest req) { return service.mine(req.getSession(false)); }

    @GetMapping("/me/delegation-candidates")
    public List<UserRef> candidates() { return service.candidates(); }

    @PostMapping("/me/delegations")
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Delegate some of my permissions to another user for a period (needs \"Delegate my permissions\")")
    public DelegationDto create(@RequestBody CreateRequest req) { return service.create(req); }

    @PostMapping("/me/delegations/{id}/revoke")
    @Operation(summary = "End a delegation I gave, now")
    public DelegationDto revoke(@PathVariable Long id) { return service.revoke(id); }

    @PostMapping("/me/acting-for/{id}")
    @Operation(summary = "Start acting for the person who gave me this delegation")
    public MyDelegations act(@PathVariable Long id, HttpServletRequest req) { return service.startActing(id, req.getSession(true)); }

    @DeleteMapping("/me/acting-for")
    @Operation(summary = "Stop acting for someone else (back to my own permissions)")
    public MyDelegations stop(HttpServletRequest req) { return service.stopActing(req.getSession(false)); }

    @GetMapping("/users/delegations")
    @Operation(summary = "Every delegation (administrators)")
    public List<DelegationDto> all() { return service.all(); }

    @PostMapping("/users/delegations/{id}/revoke")
    @Operation(summary = "End any delegation now (administrators)")
    public DelegationDto revokeAny(@PathVariable Long id) { return service.revoke(id); }
}
