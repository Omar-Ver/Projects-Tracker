package com.poms.web;

import com.poms.service.AttachmentService;
import com.poms.web.dto.EmployeeDtos.AttachmentDto;
import com.poms.web.dto.EmployeeDtos.AttachmentNoteRequest;
import jakarta.validation.Valid;
import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.List;

/** Files on a person's profile. Viewing: anyone who can see people; adding, renaming notes and removing: "Edit employees". */
@RestController
@RequestMapping("/api/employees/{employeeId}/attachments")
public class AttachmentController {

    private final AttachmentService service;
    private final com.poms.service.ResumeParserService resumes;

    private final com.poms.service.OfficePdfService office;

    public AttachmentController(AttachmentService service, com.poms.service.ResumeParserService resumes, com.poms.service.OfficePdfService office) { this.service = service; this.resumes = resumes; this.office = office; }

    /** Add candidate: the resume they were parsed from becomes their caliber CV (only while they have none). */
    @PostMapping(value = "/resume-cv", consumes = "multipart/form-data")
    public AttachmentDto resumeCv(@PathVariable Long employeeId, @RequestParam("file") MultipartFile file) throws IOException {
        return service.addResumeCv(employeeId, file.getOriginalFilename(), file.getBytes());
    }

    /** A Word file as PDF made by LibreOffice: looks the same as in Word. 404 where LibreOffice isn't installed. */
    @GetMapping("/{id}/pdf")
    public ResponseEntity<byte[]> pdf(@PathVariable Long employeeId, @PathVariable Long id) {
        AttachmentService.FileOut f = service.file(employeeId, id);
        byte[] pdf = office.toPdf("a" + id + ":" + java.util.Arrays.hashCode(f.data()), f.fileName(), f.data());
        if (pdf == null) return ResponseEntity.notFound().build();
        return ResponseEntity.ok().contentType(org.springframework.http.MediaType.APPLICATION_PDF)
                .header("Content-Disposition", "inline").header("Cache-Control", "private, no-store").body(pdf);
    }

    /** A Word (.docx) file as HTML, to read it here without downloading. */
    @GetMapping("/{id}/word")
    public java.util.Map<String, String> word(@PathVariable Long employeeId, @PathVariable Long id) {
        AttachmentService.FileOut f = service.file(employeeId, id);
        return java.util.Map.of("html", com.poms.service.WordPreview.html(f.fileName(), f.data()));
    }

    /** Read a PDF / Word (.docx) file on the profile as a resume: skills, experience, title... to confirm before applying. */
    @GetMapping("/{id}/resume")
    public com.poms.web.dto.SystemDtos.ParsedResume resume(@PathVariable Long employeeId, @PathVariable Long id) {
        AttachmentService.FileOut f = service.file(employeeId, id);
        return resumes.parse(f.fileName(), f.data(), employeeId);
    }

    @GetMapping
    public List<AttachmentDto> list(@PathVariable Long employeeId) { return service.list(employeeId, false); }

    /** An e-mail dropped on the card: what it holds, so the person picks what to keep (nothing is saved yet). */
    @PostMapping(value = "/email-preview", consumes = "multipart/form-data")
    public AttachmentService.EmailPeek emailPreview(@PathVariable Long employeeId, @RequestParam("file") MultipartFile file) throws IOException {
        return service.peekEmail(employeeId, file.getOriginalFilename(), file.getBytes(), false);
    }

    /** Keeps the chosen attachments of the dropped e-mail, each as if attached by hand. */
    @PostMapping(value = "/from-email", consumes = "multipart/form-data")
    public List<AttachmentDto> fromEmail(@PathVariable Long employeeId, @RequestParam("file") MultipartFile file,
                                         @RequestParam List<Integer> indexes) throws IOException {
        return service.addFromEmail(employeeId, file.getOriginalFilename(), file.getBytes(), indexes, null, false);
    }

    @PostMapping(consumes = "multipart/form-data")
    public AttachmentDto add(@PathVariable Long employeeId, @RequestParam("file") MultipartFile file,
                             @RequestParam(required = false) String note) throws IOException {
        return service.add(employeeId, file.getOriginalFilename(), file.getBytes(), note);
    }

    /** The file: PDFs and pictures open in the browser; e-mails download so Outlook (or the default mail app) opens them. download=true always downloads. */
    @GetMapping("/{id}/file")
    public ResponseEntity<byte[]> file(@PathVariable Long employeeId, @PathVariable Long id, @RequestParam(defaultValue = "false") boolean download) {
        return send(service.file(employeeId, id), download);
    }

    /** A stored file for the browser: shown in the page when it may be, otherwise downloaded; never sniffed or cached. */
    static ResponseEntity<byte[]> send(AttachmentService.FileOut f, boolean download) {
        boolean inline = f.inline() && !download;
        ContentDisposition cd = (inline ? ContentDisposition.inline() : ContentDisposition.attachment())
                .filename(f.fileName(), StandardCharsets.UTF_8).build();
        ResponseEntity.BodyBuilder r = ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(f.contentType()))
                .header(HttpHeaders.CONTENT_DISPOSITION, cd.toString())
                .header("X-Content-Type-Options", "nosniff")
                .header(HttpHeaders.CACHE_CONTROL, "private, no-store");
        if (f.contentType().startsWith("image/")) r.header("Content-Security-Policy", "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'");
        return r.body(f.data());
    }

    /** A saved e-mail read for viewing: headers, body and its own attachments. */
    @GetMapping("/{id}/email")
    public com.poms.web.dto.EmployeeDtos.EmailView email(@PathVariable Long employeeId, @PathVariable Long id) { return service.email(employeeId, id); }

    /** One of the e-mail's own attachments (always downloaded). */
    @GetMapping("/{id}/email/attachments/{index}")
    public ResponseEntity<byte[]> emailAttachment(@PathVariable Long employeeId, @PathVariable Long id, @PathVariable int index) {
        AttachmentService.FileOut f = service.emailAttachment(employeeId, id, index);
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_OCTET_STREAM)
                .header(HttpHeaders.CONTENT_DISPOSITION, ContentDisposition.attachment().filename(f.fileName(), StandardCharsets.UTF_8).build().toString())
                .header("X-Content-Type-Options", "nosniff").header(HttpHeaders.CACHE_CONTROL, "private, no-store").body(f.data());
    }

    @PutMapping("/{id}")
    public AttachmentDto note(@PathVariable Long employeeId, @PathVariable Long id, @Valid @RequestBody AttachmentNoteRequest req) {
        return service.setNote(employeeId, id, req.note());
    }

    /** Marks this file as the caliber CV (only one per person: the earlier one is unmarked). */
    @PutMapping("/{id}/cv")
    public AttachmentDto markCv(@PathVariable Long employeeId, @PathVariable Long id) { return service.setCv(employeeId, id, true); }

    @DeleteMapping("/{id}/cv")
    public AttachmentDto unmarkCv(@PathVariable Long employeeId, @PathVariable Long id) { return service.setCv(employeeId, id, false); }

    @DeleteMapping("/{id}")
    public void delete(@PathVariable Long employeeId, @PathVariable Long id) { service.delete(employeeId, id); }
}
