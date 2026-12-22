package com.poms.web;

import com.poms.domain.ClientLogo;
import com.poms.service.ClientService;
import com.poms.web.dto.ClientDtos.ClientAccess;
import com.poms.web.dto.ClientDtos.ClientDto;
import com.poms.web.dto.ClientDtos.ClientRequest;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;
import java.util.concurrent.TimeUnit;

@RestController
@RequestMapping("/api/clients")
@Tag(name = "Clients")
public class ClientController {

    private final ClientService service;

    public ClientController(ClientService service) { this.service = service; }

    @GetMapping
    @Operation(summary = "All clients, with their projects, PO counts and SPOCs")
    public List<ClientDto> list() { return service.list(); }

    @GetMapping("/{id}")
    public ClientDto get(@PathVariable Long id) { return service.get(id); }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public ClientDto create(@Valid @RequestBody ClientRequest req) { return service.create(req); }

    @PutMapping("/{id}")
    public ClientDto update(@PathVariable Long id, @Valid @RequestBody ClientRequest req) { return service.update(id, req); }

    @GetMapping("/access-choices")
    @Operation(summary = "The users and roles that can be chosen to see a client")
    public com.poms.web.dto.ClientDtos.ClientAccessChoices accessChoices() { return service.accessChoices(); }

    @GetMapping("/{id}/access")
    public ClientAccess access(@PathVariable Long id) { return service.access(id); }

    @PutMapping("/{id}/access")
    @Operation(summary = "Choose who may see the client and everything under it (administrators and \"Client visibility\")")
    public ClientAccess setAccess(@PathVariable Long id, @Valid @RequestBody ClientAccess req) { return service.setAccess(id, req); }

    /** Its address changes with every new logo (?v=), so browsers may keep it. */
    @GetMapping("/{id}/logo")
    public ResponseEntity<byte[]> logo(@PathVariable Long id) {
        ClientLogo l = service.logo(id);
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(l.getContentType()))
                .cacheControl(CacheControl.maxAge(365, TimeUnit.DAYS).cachePrivate().immutable()).body(l.getData());
    }

    @PostMapping(value = "/{id}/logo", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Set or replace the client's logo (PNG, JPEG or GIF)")
    public ClientDto setLogo(@PathVariable Long id, @RequestParam("file") MultipartFile file) throws IOException { return service.setLogo(id, file.getBytes()); }

    @DeleteMapping("/{id}/logo")
    public ClientDto removeLogo(@PathVariable Long id) { return service.removeLogo(id); }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Delete a client that has no projects")
    public void delete(@PathVariable Long id) { service.delete(id); }
}
