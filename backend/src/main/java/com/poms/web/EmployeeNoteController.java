package com.poms.web;

import com.poms.service.EmployeeNoteService;
import com.poms.service.EmployeeNoteService.NoteDto;
import com.poms.service.EmployeeNoteService.NoteRequest;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

import java.util.List;

/** Notes on a candidate's profile (see EmployeeNoteService; who may add them: SecurityConfig). */
@RestController
@RequestMapping("/api/employees/{employeeId}/notes")
public class EmployeeNoteController {
    private final EmployeeNoteService service;
    public EmployeeNoteController(EmployeeNoteService service) { this.service = service; }

    @GetMapping
    public List<NoteDto> list(@PathVariable Long employeeId) { return service.list(employeeId); }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    public NoteDto add(@PathVariable Long employeeId, @RequestBody NoteRequest req) { return service.add(employeeId, req); }

    @PutMapping("/{noteId}")
    public NoteDto edit(@PathVariable Long employeeId, @PathVariable Long noteId, @RequestBody NoteRequest req) { return service.edit(employeeId, noteId, req); }
}
