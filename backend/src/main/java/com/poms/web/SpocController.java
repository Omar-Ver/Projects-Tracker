package com.poms.web;

import com.poms.service.SpocService;
import com.poms.web.dto.SpocDtos.SpocProfileDto;
import com.poms.web.dto.SpocDtos.SpocProfileRequest;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/spocs")
@Tag(name = "Project SPOC profiles")
public class SpocController {

    private final SpocService service;

    public SpocController(SpocService service) { this.service = service; }

    @GetMapping
    @Operation(summary = "All SPOC profiles, with how many POs each one has")
    public List<SpocProfileDto> list() { return service.list(); }

    @GetMapping("/{id}")
    public SpocProfileDto get(@PathVariable Long id) { return service.get(id); }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    @Operation(summary = "Create a profile for a SPOC (POs with that SPOC name are linked to it)")
    public SpocProfileDto create(@Valid @RequestBody SpocProfileRequest req) { return service.create(req); }

    @PutMapping("/{id}")
    @Operation(summary = "Edit a SPOC profile; a new name or email is applied to the SPOC's POs too")
    public SpocProfileDto update(@PathVariable Long id, @Valid @RequestBody SpocProfileRequest req) { return service.update(id, req); }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Delete a SPOC profile (the POs keep the SPOC name)")
    public void delete(@PathVariable Long id) { service.delete(id); }
}
