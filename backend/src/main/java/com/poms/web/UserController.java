package com.poms.web;

import com.poms.service.UserService;
import com.poms.web.dto.AuthDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/users")
@Tag(name = "Users", description = "User accounts and roles (administrators only)")
public class UserController {

    private final UserService users;

    public UserController(UserService users) { this.users = users; }

    @GetMapping
    public List<UserDto> list() { return users.list(); }

    @GetMapping("/titles")
    @Operation(summary = "Users and their titles, for whoever may set them")
    public List<UserTitleDto> titles() { return users.titles(); }

    @PutMapping("/{id}/title")
    public UserTitleDto title(@PathVariable Long id, @Valid @RequestBody TitleRequest req) { return users.setTitle(id, req.title()); }

    @GetMapping("/catalog")
    @Operation(summary = "Role presets and the permissions they grant")
    public Catalog catalog() { return users.catalog(); }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create a user; returns the temporary password once")
    public UserWithPassword create(@Valid @RequestBody CreateUserRequest req) { return users.create(req); }

    @PutMapping("/{id}")
    public UserDto update(@PathVariable Long id, @Valid @RequestBody UpdateUserRequest req, Authentication auth) {
        return users.update(id, req, auth.getName());
    }

    @PutMapping("/{id}/status")
    @Operation(summary = "Deactivate or reactivate an account")
    public UserDto status(@PathVariable Long id, @RequestBody UserStatusRequest req, Authentication auth) {
        return users.setEnabled(id, req.enabled(), auth.getName());
    }

    @PostMapping("/{id}/reset-password")
    @Operation(summary = "Issue a new temporary password (user must change it at next sign-in)")
    public UserWithPassword resetPassword(@PathVariable Long id) { return users.resetPassword(id); }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id, Authentication auth) { users.delete(id, auth.getName()); }
}
