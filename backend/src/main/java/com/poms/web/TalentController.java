package com.poms.web;

import com.poms.domain.TalentFile;
import com.poms.domain.TalentPicture;
import com.poms.service.AttachmentService;
import com.poms.service.OfficePdfService;
import com.poms.service.TalentService;
import com.poms.service.TalentTableService;
import com.poms.web.dto.EmployeeDtos.EmailView;
import com.poms.web.dto.SettingsDtos.AuditDto;
import com.poms.web.dto.TalentDtos.*;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.validation.Valid;
import org.springframework.http.*;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;
import java.util.Map;
import java.util.concurrent.TimeUnit;

/** The Talent Pool. Who may do what is set per address in SecurityConfig: see, add and assess, decide. */
@RestController
@RequestMapping("/api/talent")
@Tag(name = "Talent Pool")
public class TalentController {

    private final TalentService service;
    private final OfficePdfService office;
    private final TalentTableService tables;

    public TalentController(TalentService service, OfficePdfService office, TalentTableService tables) { this.service = service; this.office = office; this.tables = tables; }

    @GetMapping
    @Operation(summary = "Open positions the user can see and the candidates for them")
    public Board board() { return service.board(); }

    // ---- saved candidate tables: whoever sees the pool keeps their own

    @GetMapping("/tables")
    @Operation(summary = "The user's saved candidate tables and those shared with them")
    public SavedTables tables() { return tables.list(); }

    @PostMapping("/tables")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Long> saveTable(@Valid @RequestBody TableRequest r) { return Map.of("id", tables.create(r)); }

    @PutMapping("/tables/{id}")
    public void changeTable(@PathVariable Long id, @Valid @RequestBody TableRequest r) { tables.update(id, r); }

    @DeleteMapping("/tables/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void deleteTable(@PathVariable Long id) { tables.delete(id); }

    @PutMapping("/tables/first")
    @Operation(summary = "Which saved table the user starts with; none without an id")
    public void startWith(@RequestBody StartWithRequest r) { tables.startWith(r.id()); }

    // ---- adding and assessing ("Add & assess candidates")

    @PostMapping(value = "/read-cv", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    @Operation(summary = "Read a CV or a profile saved from LinkedIn as PDF (nothing is saved)")
    public ReadCv read(@RequestParam("file") MultipartFile file) throws IOException { return service.read(file.getOriginalFilename(), file.getBytes()); }

    @PostMapping("/candidates")
    @ResponseStatus(HttpStatus.CREATED)
    public Map<String, Long> create(@Valid @RequestBody CandidateRequest r) { return Map.of("id", service.create(r)); }

    @PutMapping("/candidates/{id}")
    public void update(@PathVariable Long id, @Valid @RequestBody CandidateRequest r) { service.update(id, r); }

    @PostMapping("/candidates/{id}/positions")
    public void assign(@PathVariable Long id, @Valid @RequestBody PositionsRequest r) { service.assign(id, r.vacancyIds(), r.undo()); }

    @PostMapping("/candidates/{id}/positions/remove")
    public void remove(@PathVariable Long id, @Valid @RequestBody PositionsRequest r) { service.remove(id, r.vacancyIds()); }

    @PostMapping("/candidates/{id}/added-by-mistake")
    @Operation(summary = "Takes them off every position and out of the pool; whoever added them may, until a decision is made, or whoever decides. Can be restored like the discarded")
    public void addedByMistake(@PathVariable Long id) { service.addedByMistake(id); }

    @PutMapping("/candidates/{id}/positions/{vacancyId}/client-status")
    @Operation(summary = "Where the client stands on this candidate for this position; blank clears it")
    public void clientStatus(@PathVariable Long id, @PathVariable Long vacancyId, @Valid @RequestBody ClientStatusRequest r) { service.clientStatus(id, vacancyId, r.status()); }

    @PutMapping("/candidates/{id}/pipeline")
    public void pipeline(@PathVariable Long id, @Valid @RequestBody PipelineRequest r) { service.pipeline(id, r); }

    @PostMapping("/candidates/{id}/restore")
    public void restore(@PathVariable Long id) { service.restore(id); }

    // ---- deciding ("Accept, reject & discard")

    @PostMapping("/candidates/{id}/decision/reject")
    public void reject(@PathVariable Long id, @Valid @RequestBody RejectRequest r) { service.reject(id, r); }

    @PostMapping("/candidates/{id}/decision/undo-reject")
    public void unreject(@PathVariable Long id, @Valid @RequestBody PositionsRequest r) { service.unreject(id, r.vacancyIds()); }

    @PostMapping("/candidates/{id}/decision/accept/{vacancyId}")
    public void accept(@PathVariable Long id, @PathVariable Long vacancyId) { service.accept(id, vacancyId); }

    @PostMapping("/candidates/{id}/decision/undo-accept/{vacancyId}")
    public void unaccept(@PathVariable Long id, @PathVariable Long vacancyId) { service.unaccept(id, vacancyId); }

    @PutMapping("/candidates/{id}/decision/joining/{vacancyId}")
    @Operation(summary = "When the accepted candidate joins; without a date: not known yet. Once onboarded it is the employee's hiring date")
    public void joining(@PathVariable Long id, @PathVariable Long vacancyId, @Valid @RequestBody JoinDateRequest r) { service.joinDate(id, vacancyId, r.date()); }

    @PutMapping("/candidates/{id}/decision/more/{vacancyId}")
    @Operation(summary = "The exception: candidates may still be added although this one is accepted")
    public void more(@PathVariable Long id, @PathVariable Long vacancyId, @Valid @RequestBody MoreRequest r) { service.more(id, vacancyId, r); }

    @PostMapping("/farewells/seen")
    @Operation(summary = "The user has seen these positions vanish: not shown to them again")
    public void seen(@Valid @RequestBody SeenRequest r) { service.farewellsSeen(r.vacancyIds()); }

    @PostMapping("/candidates/{id}/decision/discard")
    public void discard(@PathVariable Long id) { service.discard(id); }

    @DeleteMapping("/candidates/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @Operation(summary = "Delete a discarded candidate for good")
    public void delete(@PathVariable Long id) { service.delete(id); }

    // ---- hiring

    @GetMapping("/hire/{id}")
    @Operation(summary = "What the hiring form starts from, for an accepted candidate")
    public HirePrefill prefill(@PathVariable Long id) { return service.prefill(id); }

    // ---- picture, files, history

    @GetMapping("/candidates/{id}/picture")
    public ResponseEntity<byte[]> picture(@PathVariable Long id) {
        TalentPicture p = service.picture(id);
        return pictureOut(p.getContentType(), p.getData());
    }

    /** Its address changes with every new picture (?v=), so the browser may keep it. */
    static ResponseEntity<byte[]> pictureOut(String type, byte[] data) {
        return ResponseEntity.ok().contentType(MediaType.parseMediaType(type)).header("X-Content-Type-Options", "nosniff")
                .cacheControl(CacheControl.maxAge(30, TimeUnit.DAYS).cachePrivate()).body(data);
    }

    @PostMapping(value = "/candidates/{id}/picture", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public void setPicture(@PathVariable Long id, @RequestParam("file") MultipartFile file) throws IOException { service.setPicture(id, file.getBytes()); }

    @DeleteMapping("/candidates/{id}/picture")
    public void removePicture(@PathVariable Long id) { service.removePicture(id); }

    @GetMapping("/candidates/{id}/history")
    public List<AuditDto> history(@PathVariable Long id) { return service.history(id); }

    @PostMapping(value = "/candidates/{id}/files", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public void addFile(@PathVariable Long id, @RequestParam("file") MultipartFile file, @RequestParam TalentFile.Purpose purpose) throws IOException {
        service.addFile(id, purpose, file.getOriginalFilename(), file.getBytes());
    }

    @DeleteMapping("/candidates/{id}/files/{fileId}")
    public void removeFile(@PathVariable Long id, @PathVariable Long fileId) { service.removeFile(id, fileId); }

    @GetMapping("/candidates/{id}/files/{fileId}/file")
    public ResponseEntity<byte[]> file(@PathVariable Long id, @PathVariable Long fileId, @RequestParam(defaultValue = "false") boolean download) {
        return AttachmentController.send(service.download(id, fileId), download);
    }

    @GetMapping("/candidates/{id}/files/{fileId}/email")
    public EmailView email(@PathVariable Long id, @PathVariable Long fileId) { return AttachmentService.emailView(service.download(id, fileId)); }

    @GetMapping("/candidates/{id}/files/{fileId}/email/attachments/{index}")
    public ResponseEntity<byte[]> emailAttachment(@PathVariable Long id, @PathVariable Long fileId, @PathVariable int index) {
        return AttachmentController.send(AttachmentService.emailPart(service.download(id, fileId), index), true);
    }

    @GetMapping("/candidates/{id}/files/{fileId}/word")
    public Map<String, String> word(@PathVariable Long id, @PathVariable Long fileId) {
        AttachmentService.FileOut f = service.download(id, fileId);
        return Map.of("html", com.poms.service.WordPreview.html(f.fileName(), f.data()));
    }

    @GetMapping("/candidates/{id}/files/{fileId}/pdf")
    public ResponseEntity<byte[]> pdf(@PathVariable Long id, @PathVariable Long fileId) {
        AttachmentService.FileOut f = service.download(id, fileId);
        byte[] pdf = office.toPdf("t" + fileId + ":" + java.util.Arrays.hashCode(f.data()), f.fileName(), f.data());
        if (pdf == null) return ResponseEntity.notFound().build();
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_PDF).header("Content-Disposition", "inline").header("Cache-Control", "private, no-store").body(pdf);
    }
}
