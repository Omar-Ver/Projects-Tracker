package com.poms.web;

import com.poms.service.AttachmentService;
import com.poms.web.dto.EmployeeDtos.AttachmentDto;
import com.poms.web.dto.EmployeeDtos.AttachmentNoteRequest;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.util.List;

/**
 * A person's personal documents (national ID, passport, military status...). Everything here, reading included, needs
 * the "Personal documents" permission (see SecurityConfig); the ordinary Files list never shows them.
 */
@RestController
@RequestMapping("/api/employees/{employeeId}/documents")
public class PersonalDocumentController {

    private final AttachmentService service;

    private final com.poms.service.OfficePdfService office;

    public PersonalDocumentController(AttachmentService service, com.poms.service.OfficePdfService office) { this.service = service; this.office = office; }

    @GetMapping
    public List<AttachmentDto> list(@PathVariable Long employeeId) { return service.list(employeeId, true); }

    /** The kinds of document offered when attaching one. */
    @GetMapping("/types")
    public List<String> types() { return AttachmentService.DOC_TYPES; }

    /** An e-mail dropped on the card: what it holds, so the person picks what to keep (nothing is saved yet). */
    @PostMapping(value = "/email-preview", consumes = "multipart/form-data")
    public AttachmentService.EmailPeek emailPreview(@PathVariable Long employeeId, @RequestParam("file") MultipartFile file) throws IOException {
        return service.peekEmail(employeeId, file.getOriginalFilename(), file.getBytes(), true);
    }

    /** Keeps the chosen attachments of the dropped e-mail, each as if attached by hand. */
    @PostMapping(value = "/from-email", consumes = "multipart/form-data")
    public List<AttachmentDto> fromEmail(@PathVariable Long employeeId, @RequestParam("file") MultipartFile file,
                                         @RequestParam List<Integer> indexes, @RequestParam(required = false) List<String> docTypes) throws IOException {
        return service.addFromEmail(employeeId, file.getOriginalFilename(), file.getBytes(), indexes, docTypes, true);
    }

    @PostMapping(consumes = "multipart/form-data")
    public AttachmentDto add(@PathVariable Long employeeId, @RequestParam("file") MultipartFile file,
                             @RequestParam(required = false) String docType, @RequestParam(required = false) String note) throws IOException {
        return service.add(employeeId, file.getOriginalFilename(), file.getBytes(), note, true, docType);
    }

    /** A Word file as PDF made by LibreOffice: looks the same as in Word. 404 where LibreOffice isn't installed. */
    @GetMapping("/{id}/pdf")
    public ResponseEntity<byte[]> pdf(@PathVariable Long employeeId, @PathVariable Long id) {
        AttachmentService.FileOut f = service.file(employeeId, id, true);
        byte[] pdf = office.toPdf("p" + id + ":" + java.util.Arrays.hashCode(f.data()), f.fileName(), f.data());
        if (pdf == null) return ResponseEntity.notFound().build();
        return ResponseEntity.ok().contentType(org.springframework.http.MediaType.APPLICATION_PDF)
                .header("Content-Disposition", "inline").header("Cache-Control", "private, no-store").body(pdf);
    }

    /** A Word (.docx) document as HTML, to read it here. */
    @GetMapping("/{id}/word")
    public java.util.Map<String, String> word(@PathVariable Long employeeId, @PathVariable Long id) {
        AttachmentService.FileOut f = service.file(employeeId, id, true);
        return java.util.Map.of("html", com.poms.service.WordPreview.html(f.fileName(), f.data()));
    }

    @GetMapping("/{id}/file")
    public ResponseEntity<byte[]> file(@PathVariable Long employeeId, @PathVariable Long id, @RequestParam(defaultValue = "false") boolean download) {
        return AttachmentController.send(service.file(employeeId, id, true), download);
    }

    /** Change the note and/or the kind of document. */
    @PutMapping("/{id}")
    public AttachmentDto update(@PathVariable Long employeeId, @PathVariable Long id, @Valid @RequestBody AttachmentNoteRequest req) {
        return service.setNote(employeeId, id, req.note(), req.docType(), true);
    }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable Long employeeId, @PathVariable Long id) { service.delete(employeeId, id, true); }
}
