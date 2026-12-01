package com.poms.web;

import com.poms.service.UserService;
import com.poms.web.dto.AuthDtos.RoleDto;
import com.poms.web.dto.AuthDtos.RoleRequest;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Roles: named permission sets (sections, fields, changes) assigned to users. Administrators only (SecurityConfig). */
@RestController
@RequestMapping("/api/roles")
@Tag(name = "Roles", description = "Roles and the sections, fields and changes they allow (administrators only)")
public class RoleController {

    private final UserService users;

    public RoleController(UserService users) { this.users = users; }

    @GetMapping
    public List<RoleDto> list() { return users.listRoles(); }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public RoleDto create(@Valid @RequestBody RoleRequest req) { return users.createRole(req); }

    @PutMapping("/{id}")
    @Operation(summary = "Change a role; everyone with it gets the new permissions immediately")
    public RoleDto update(@PathVariable Long id, @Valid @RequestBody RoleRequest req, Authentication auth) {
        return users.updateRole(id, req, auth.getName());
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id) { users.deleteRole(id); }
}
