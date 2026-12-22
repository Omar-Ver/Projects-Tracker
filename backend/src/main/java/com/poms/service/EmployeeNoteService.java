package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.Employee;
import com.poms.domain.EmployeeNote;
import com.poms.repository.AppUserRepository;
import com.poms.repository.EmployeeNoteRepository;
import com.poms.repository.EmployeeRepository;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Instant;
import java.util.List;
import java.util.Map;

/**
 * Notes on a candidate's profile. Anyone who sees the profile reads them; adding one needs "Add notes". A note can be
 * changed by whoever wrote it during the first 48 hours, then it is fixed. The newest note is also kept on the
 * employee (its "notes" field), so reports and Excel sheets keep showing the latest one.
 */
@Service
public class EmployeeNoteService {
    public record NoteDto(Long id, String text, String createdBy, String createdByName, Instant createdAt, Instant editedAt,
                          Instant editableUntil, boolean canEdit) {}
    public record NoteRequest(String text) {}

    private static final int MAX = 2000;
    private final EmployeeNoteRepository notes;
    private final EmployeeRepository employees;
    private final AppUserRepository users;
    private final AuditService audit;

    public EmployeeNoteService(EmployeeNoteRepository notes, EmployeeRepository employees, AppUserRepository users, AuditService audit) {
        this.notes = notes; this.employees = employees; this.users = users; this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<NoteDto> list(Long employeeId) {
        find(employeeId);
        Instant now = Instant.now();
        return notes.findByEmployeeIdOrderByCreatedAtDescIdDesc(employeeId).stream().map(n -> dto(n, now)).toList();
    }

    @Transactional
    public NoteDto add(Long employeeId, NoteRequest req) {
        Employee e = find(employeeId);
        String text = clean(req);
        String me = AuditService.currentUser();
        EmployeeNote n = notes.save(new EmployeeNote(e, text, me, users.findByUsername(me).map(u -> u.getFullName()).orElse(me)));
        e.setNotes(text);   // the latest note, for reports and sheets
        audit.record("NOTE_ADDED", "Employee", e.getId(), e.getEmployeeId(), "Note added: " + shorten(text));
        return dto(n, Instant.now());
    }

    @Transactional
    public NoteDto edit(Long employeeId, Long noteId, NoteRequest req) {
        Employee e = find(employeeId);
        EmployeeNote n = notes.findById(noteId).filter(x -> x.getEmployee().getId().equals(employeeId))
                .orElseThrow(() -> ApiException.notFound("Note " + noteId + " not found."));
        Instant now = Instant.now();
        if (!n.getCreatedBy().equals(AuditService.currentUser()))
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "Only the person who wrote a note may change it.", null);
        if (!n.editableNow(now))
            throw ApiException.rule("A note can only be changed within 48 hours of writing it.", Map.of("text", "This note is fixed now; add a new note instead."));
        String text = clean(req);
        String before = n.getText();
        if (!before.equals(text)) {
            n.edit(text, now);
            // still the newest? then the employee's latest note follows
            notes.findFirstByEmployeeIdOrderByCreatedAtDescIdDesc(employeeId).filter(x -> x.getId().equals(n.getId())).ifPresent(x -> e.setNotes(text));
            audit.record("NOTE_EDITED", "Employee", e.getId(), e.getEmployeeId(), "Note changed: " + shorten(before) + " → " + shorten(text));
        }
        return dto(n, now);
    }

    private NoteDto dto(EmployeeNote n, Instant now) {
        boolean mine = n.getCreatedBy().equals(AuditService.currentUser());
        return new NoteDto(n.getId(), n.getText(), n.getCreatedBy(), n.getCreatedByName(), n.getCreatedAt(), n.getEditedAt(),
                n.editableUntil(), mine && n.editableNow(now) && com.poms.security.Access.can(com.poms.domain.Permission.EMPLOYEE_NOTES));
    }

    private Employee find(Long id) { return employees.findById(id).orElseThrow(() -> ApiException.notFound("Employee " + id + " not found.")); }

    private static String clean(NoteRequest req) {
        String t = req == null || req.text() == null ? "" : req.text().trim();
        if (t.isEmpty()) throw ApiException.rule("Write the note.", Map.of("text", "The note is empty."));
        if (t.length() > MAX) throw ApiException.rule("The note is too long.", Map.of("text", "At most " + MAX + " characters."));
        return t;
    }

    private static String shorten(String s) { return s.length() > 120 ? s.substring(0, 117) + "…" : s; }
}
