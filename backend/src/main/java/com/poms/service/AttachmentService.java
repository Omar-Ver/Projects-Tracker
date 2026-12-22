package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.Employee;
import com.poms.domain.EmployeeAttachment;
import com.poms.domain.EmployeeAttachment.Kind;
import com.poms.repository.EmployeeAttachmentRepository;
import com.poms.repository.EmployeeRepository;
import com.poms.web.dto.EmployeeDtos.AttachmentDto;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Files on a person's profile: e-mails (.eml, .msg), PDFs and pictures. The type is checked from the file's first
 * bytes, not only its name, so a renamed web page or script can't be stored as a "PDF" and opened in the browser.
 */
@Service
public class AttachmentService {

    public static final long MAX_BYTES = 25L * 1024 * 1024;

    /** What the browser gets: the stored file, and whether it may be shown in the page (PDFs, pictures) or downloaded (e-mails). */
    public record FileOut(String fileName, String contentType, byte[] data, boolean inline) {}

    private final EmployeeAttachmentRepository attachments;
    private final EmployeeRepository employees;
    private final AuditService audit;

    public AttachmentService(EmployeeAttachmentRepository attachments, EmployeeRepository employees, AuditService audit) {
        this.attachments = attachments; this.employees = employees; this.audit = audit;
    }

    /** personal: the person's personal documents (ID, passport...) instead of their ordinary files. */
    @Transactional(readOnly = true)
    public List<AttachmentDto> list(Long employeeId, boolean personal) {
        employee(employeeId);
        return attachments.findByEmployeeIdAndPersonalOrderByCvDescUploadedAtDescIdDesc(employeeId, personal).stream()
                .map(r -> new AttachmentDto(r.getId(), r.getKind().name(), r.getFileName(), r.getContentType(), r.getSizeBytes(),
                        r.getNote(), r.getUploadedBy(), r.getUploadedAt(), Boolean.TRUE.equals(r.getCv()), r.getDocType()))
                .toList();
    }

    @Transactional
    public AttachmentDto add(Long employeeId, String originalName, byte[] data, String note) { return add(employeeId, originalName, data, note, false, null); }

    @Transactional
    public AttachmentDto add(Long employeeId, String originalName, byte[] data, String note, boolean personal, String docType) {
        Employee e = employee(employeeId);
        Checked f = check(originalName, data);
        String name = f.name(), type = f.contentType();
        Kind kind = f.kind();
        if (personal && kind == Kind.EMAIL)
            throw ApiException.rule("An e-mail can't be a personal document.", Map.of("file", "Attach the document itself: a PDF, a Word file or a picture."));
        String n = note == null || note.isBlank() ? null : note.trim();
        if (n != null && n.length() > 500) n = n.substring(0, 500);
        String dt = personal ? docType(docType) : null;
        EmployeeAttachment a = new EmployeeAttachment(e, kind, name, type, n, currentUser(), data);
        a.setPersonal(personal);
        a.setDocType(dt);
        attachments.save(a);
        // a personal document's note may hold an ID number: the audit names only the document
        audit.record(personal ? "PERSONAL_DOCUMENT_ADDED" : "ATTACHMENT_ADDED", "Employee", e.getId(), e.getEmployeeId(),
                personal ? dt + ": " + name : name + " (" + readable(data.length) + ")" + (n == null ? "" : ": " + n));
        return dto(a);
    }

    /** A file that may be kept: its clean name, what it really is and how it is served. */
    record Checked(String name, Kind kind, String contentType) {}

    /** Refuses anything that isn't one of the kinds kept, or isn't what its name says. */
    static Checked check(String originalName, byte[] data) {
        if (data == null || data.length == 0) throw ApiException.rule("The file is empty.");
        if (data.length > MAX_BYTES) throw ApiException.rule("File too large (max 25 MB).");
        String name = cleanName(originalName);
        String ext = name.contains(".") ? name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT) : "";
        Kind kind;
        String type;
        switch (ext) {
            case "pdf" -> { require(startsWith(data, "%PDF"), name, "a PDF"); kind = Kind.PDF; type = "application/pdf"; }
            case "png" -> { require(startsWith(data, 0x89, 'P', 'N', 'G'), name, "a PNG picture"); kind = Kind.IMAGE; type = "image/png"; }
            case "jpg", "jpeg" -> { require(startsWith(data, 0xFF, 0xD8, 0xFF), name, "a JPEG picture"); kind = Kind.IMAGE; type = "image/jpeg"; }
            case "gif" -> { require(startsWith(data, "GIF8"), name, "a GIF picture"); kind = Kind.IMAGE; type = "image/gif"; }
            case "webp" -> { require(startsWith(data, "RIFF") && data.length > 12 && new String(data, 8, 4, StandardCharsets.ISO_8859_1).equals("WEBP"), name, "a WebP picture"); kind = Kind.IMAGE; type = "image/webp"; }
            case "msg" -> { require(startsWith(data, 0xD0, 0xCF, 0x11, 0xE0), name, "an Outlook message"); kind = Kind.EMAIL; type = "application/vnd.ms-outlook"; }
            case "eml" -> { require(looksLikeEmail(data), name, "an e-mail (.eml)"); kind = Kind.EMAIL; type = "message/rfc822"; }
            case "docx" -> { require(startsWith(data, 0x50, 0x4B, 0x03, 0x04), name, "a Word document"); kind = Kind.WORD; type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"; }
            case "doc" -> { require(startsWith(data, 0xD0, 0xCF, 0x11, 0xE0), name, "a Word document"); kind = Kind.WORD; type = "application/msword"; }
            default -> throw ApiException.rule("This type of file can't be attached.",
                    Map.of("file", "Attach e-mails (.eml, .msg), PDFs, Word files (.doc, .docx) or pictures (.png, .jpg, .gif, .webp). Save an Outlook e-mail with File > Save As, or drag it out of Outlook."));
        }
        return new Checked(name, kind, type);
    }

    @Transactional(readOnly = true)
    public FileOut file(Long employeeId, Long id) { return file(employeeId, id, false); }

    @Transactional(readOnly = true)
    public FileOut file(Long employeeId, Long id, boolean personal) {
        EmployeeAttachment a = find(employeeId, id, personal);
        // PDFs and pictures show in the browser; e-mails and Word files download and open in Outlook / Word
        return new FileOut(a.getFileName(), a.getContentType(), a.getData(), a.getKind() == Kind.PDF || a.getKind() == Kind.IMAGE);
    }

    @Transactional
    public AttachmentDto setNote(Long employeeId, Long id, String note) { return setNote(employeeId, id, note, null, false); }

    @Transactional
    public AttachmentDto setNote(Long employeeId, Long id, String note, String docType, boolean personal) {
        EmployeeAttachment a = find(employeeId, id, personal);
        a.setNote(note == null || note.isBlank() ? null : note.trim());
        if (personal && docType != null && !docType.isBlank()) a.setDocType(docType(docType));
        return dto(a);
    }

    /** A saved e-mail (.eml or .msg) read for viewing in the app. */
    @Transactional(readOnly = true)
    public com.poms.web.dto.EmployeeDtos.EmailView email(Long employeeId, Long id) {
        return emailView(mail(find(employeeId, id)));
    }

    /** Any stored e-mail read for viewing (a file of the Talent Pool). */
    public static com.poms.web.dto.EmployeeDtos.EmailView emailView(FileOut f) { return emailView(mail(f)); }

    /** One of a stored e-mail's own attachments. */
    public static FileOut emailPart(FileOut f, int index) { return emailPart(mail(f), index); }

    private static com.poms.web.dto.EmployeeDtos.EmailView emailView(EmailReader.Mail m) {
        List<com.poms.web.dto.EmployeeDtos.EmailPart> parts = new java.util.ArrayList<>();
        for (int i = 0; i < m.attachments().size(); i++) {
            EmailReader.Part p = m.attachments().get(i);
            parts.add(new com.poms.web.dto.EmployeeDtos.EmailPart(i, p.name(), p.contentType(), p.data().length));
        }
        return new com.poms.web.dto.EmployeeDtos.EmailView(m.subject(), m.from(), m.to(), m.cc(), m.date(), m.html(), m.text(), parts);
    }

    /** One of the e-mail's own attachments, to download. */
    @Transactional(readOnly = true)
    public FileOut emailAttachment(Long employeeId, Long id, int index) {
        return emailPart(mail(find(employeeId, id)), index);
    }

    private static FileOut emailPart(EmailReader.Mail mail, int index) {
        List<EmailReader.Part> parts = mail.attachments();
        if (index < 0 || index >= parts.size()) throw ApiException.notFound("Attachment not found.");
        EmailReader.Part p = parts.get(index);
        return new FileOut(cleanName(p.name()), "application/octet-stream", p.data(), false);
    }

    private static EmailReader.Mail mail(EmployeeAttachment a) { return mail(new FileOut(a.getFileName(), a.getContentType(), a.getData(), false)); }

    private static EmailReader.Mail mail(FileOut f) {
        String n = f.fileName().toLowerCase(Locale.ROOT);
        if (!n.endsWith(".msg") && !n.endsWith(".eml")) throw ApiException.rule("This file isn't an e-mail.");
        try {
            return EmailReader.read(f.data(), n.endsWith(".msg"));
        } catch (IllegalArgumentException ex) {
            throw ApiException.rule("This e-mail couldn't be shown here: download it and open it in Outlook instead.");
        }
    }

    /** Marks the file as the person's caliber CV (the earlier one loses the mark), or takes the mark off. */
    @Transactional
    public AttachmentDto setCv(Long employeeId, Long id, boolean cv) {
        EmployeeAttachment a = find(employeeId, id);
        if (cv == a.isCv()) return dto(a);
        Employee e = a.getEmployee();
        if (cv) {
            if (a.getKind() == Kind.EMAIL) throw ApiException.rule("An e-mail can't be the CV.", Map.of("cv", "Mark the CV file itself (PDF, Word or picture)."));
            for (EmployeeAttachment other : attachments.findByEmployeeIdAndPersonalFalseAndCvTrue(employeeId)) other.setCv(false);
            attachments.flush();
        }
        a.setCv(cv);
        audit.record(cv ? "CV_MARKED" : "CV_UNMARKED", "Employee", e.getId(), e.getEmployeeId(), (cv ? "Caliber CV: " : "No longer the caliber CV: ") + a.getFileName());
        return dto(a);
    }

    /**
     * The resume a candidate was added from (Add candidate): kept on the profile as the caliber CV. Allowed to those who
     * add candidates, so only while the profile has no caliber CV yet; PDF or Word only.
     */
    @Transactional
    public AttachmentDto addResumeCv(Long employeeId, String originalName, byte[] data) {
        if (!attachments.findByEmployeeIdAndPersonalFalseAndCvTrue(employeeId).isEmpty())
            throw ApiException.rule("They already have a caliber CV.", Map.of("cv", "Add other files from the profile's Files card."));
        AttachmentDto added = add(employeeId, originalName, data, "Resume they were added from");
        if (!"PDF".equals(added.kind()) && !"WORD".equals(added.kind())) throw ApiException.rule("Only a PDF or Word resume can be the caliber CV here.");
        // the LinkedIn profile in it was on the hiring form already: what was saved there counts, also when it was emptied
        return setCv(employeeId, added.id(), true);
    }

    @Transactional
    public void delete(Long employeeId, Long id) { delete(employeeId, id, false); }

    @Transactional
    public void delete(Long employeeId, Long id, boolean personal) {
        EmployeeAttachment a = find(employeeId, id, personal);
        Employee e = a.getEmployee();
        attachments.delete(a);
        audit.record(personal ? "PERSONAL_DOCUMENT_REMOVED" : "ATTACHMENT_REMOVED", "Employee", e.getId(), e.getEmployeeId(),
                personal ? a.getDocType() + ": " + a.getFileName() : a.getFileName());
    }

    // ------------------------------------------------------------------ helpers

    private Employee employee(Long id) {
        return employees.findById(id).orElseThrow(() -> ApiException.notFound("Employee not found."));
    }

    private EmployeeAttachment find(Long employeeId, Long id) { return find(employeeId, id, false); }

    /** A file of the person in the asked scope: a personal document is "not found" through the ordinary files, and the other way round. */
    private EmployeeAttachment find(Long employeeId, Long id, boolean personal) {
        return attachments.findByIdAndEmployeeId(id, employeeId).filter(a -> a.isPersonal() == personal)
                .orElseThrow(() -> ApiException.notFound(personal ? "Document not found." : "File not found."));
    }

    // ------------------------------------------------------------------ an e-mail dropped on the card: its attachments

    /** One of a dropped e-mail's attachments: can it be kept (a PDF, Word file, picture or e-mail)? */
    public record EmailPart(int index, String name, long sizeBytes, boolean supported) {}
    public record EmailPeek(String subject, String from, List<EmailPart> attachments) {}

    private static final java.util.Set<String> KEEPABLE = java.util.Set.of("pdf", "doc", "docx", "png", "jpg", "jpeg", "gif", "webp", "eml", "msg");

    private static EmailReader.Mail readDropped(String fileName, byte[] data) {
        String n = fileName == null ? "" : fileName.toLowerCase(Locale.ROOT);
        if (data == null || data.length == 0 || !(n.endsWith(".eml") || n.endsWith(".msg"))) throw ApiException.rule("Drop an e-mail (.eml or .msg).");
        if (data.length > MAX_BYTES) throw ApiException.rule("File too large (max 25 MB).");
        try {
            return EmailReader.read(data, n.endsWith(".msg"));
        } catch (IllegalArgumentException ex) {
            throw ApiException.rule("This e-mail couldn't be read: save its attachments from Outlook and drop them instead.");
        }
    }

    private static boolean keepable(String name, boolean personal) {
        String n = cleanName(name).toLowerCase(Locale.ROOT);
        String ext = n.contains(".") ? n.substring(n.lastIndexOf('.') + 1) : "";
        return KEEPABLE.contains(ext) && !(personal && (ext.equals("eml") || ext.equals("msg")));
    }

    /** What a dropped e-mail holds, before anything is saved: the person decides what to keep. */
    @Transactional(readOnly = true)
    public EmailPeek peekEmail(Long employeeId, String fileName, byte[] data, boolean personal) {
        employee(employeeId);
        EmailReader.Mail m = readDropped(fileName, data);
        List<EmailPart> parts = new java.util.ArrayList<>();
        for (int i = 0; i < m.attachments().size(); i++) {
            EmailReader.Part p = m.attachments().get(i);
            parts.add(new EmailPart(i, cleanName(p.name()), p.data() == null ? 0 : p.data().length, keepable(p.name(), personal)));
        }
        return new EmailPeek(m.subject(), m.from(), parts);
    }

    /**
     * Keeps the chosen attachments of a dropped e-mail as files of their own, exactly as if each had been attached by hand.
     * docTypes (personal documents) goes with indexes, one each.
     */
    @Transactional
    public List<AttachmentDto> addFromEmail(Long employeeId, String fileName, byte[] data, List<Integer> indexes, List<String> docTypes, boolean personal) {
        EmailReader.Mail m = readDropped(fileName, data);
        if (indexes == null || indexes.isEmpty()) throw ApiException.rule("Choose the attachments to keep.");
        List<AttachmentDto> out = new java.util.ArrayList<>();
        for (int i = 0; i < indexes.size(); i++) {
            int index = indexes.get(i);
            if (index < 0 || index >= m.attachments().size()) throw ApiException.notFound("Attachment not found.");
            EmailReader.Part p = m.attachments().get(index);
            String type = docTypes != null && i < docTypes.size() ? docTypes.get(i) : null;
            out.add(add(employeeId, p.name(), p.data(), null, personal, type));
        }
        return out;
    }

    /** The kinds of personal document offered; anything else is kept as typed (shortened). */
    public static final List<String> DOC_TYPES = List.of("National ID", "Passport", "Military status", "Birth certificate",
            "Graduation certificate", "Criminal record", "Social insurance", "Bank account letter", "Other");

    private static String docType(String raw) {
        if (raw == null || raw.isBlank()) return "Other";
        String t = raw.trim();
        for (String d : DOC_TYPES) if (d.equalsIgnoreCase(t)) return d;
        return t.length() > 40 ? t.substring(0, 40) : t;
    }

    private static AttachmentDto dto(EmployeeAttachment a) {
        return new AttachmentDto(a.getId(), a.getKind().name(), a.getFileName(), a.getContentType(), a.getSizeBytes(),
                a.getNote(), a.getUploadedBy(), a.getUploadedAt(), a.isCv(), a.getDocType());
    }

    /** The file name without folders or characters that break a download header. */
    static String cleanName(String raw) {
        String n = raw == null ? "" : raw.replace('\\', '/');
        n = n.substring(n.lastIndexOf('/') + 1).replaceAll("[\\p{Cntrl}\"]", "").trim();
        if (n.isEmpty()) n = "file";
        if (n.length() > 255) {
            int dot = n.lastIndexOf('.');
            String ext = dot > 0 && n.length() - dot <= 10 ? n.substring(dot) : "";
            n = n.substring(0, 255 - ext.length()) + ext;
        }
        return n;
    }

    private static void require(boolean ok, String name, String what) {
        if (!ok) throw ApiException.rule("The file isn't what its name says.", Map.of("file", name + " doesn't look like " + what + "."));
    }

    private static boolean startsWith(byte[] d, String s) {
        byte[] p = s.getBytes(StandardCharsets.ISO_8859_1);
        if (d.length < p.length) return false;
        for (int i = 0; i < p.length; i++) if (d[i] != p[i]) return false;
        return true;
    }

    private static boolean startsWith(byte[] d, int... p) {
        if (d.length < p.length) return false;
        for (int i = 0; i < p.length; i++) if ((d[i] & 0xFF) != p[i]) return false;
        return true;
    }

    /** An .eml is text with mail headers (From:, Subject:, Received:, …) near the top. */
    private static boolean looksLikeEmail(byte[] d) {
        String head = new String(d, 0, Math.min(d.length, 8192), StandardCharsets.ISO_8859_1).toLowerCase(Locale.ROOT);
        return head.matches("(?s).*(^|\\n)(from|subject|received|message-id|mime-version|to|date|return-path|x-[a-z-]+):.*");
    }

    static String readable(long bytes) {
        if (bytes < 1024) return bytes + " B";
        if (bytes < 1024 * 1024) return Math.round(bytes / 1024.0) + " KB";
        return String.format(Locale.ROOT, "%.1f MB", bytes / (1024.0 * 1024));
    }

    private static String currentUser() {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        return a == null ? null : a.getName();
    }
}
