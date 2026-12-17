package com.poms.web;

import com.poms.common.ApiException;
import com.poms.domain.SavedFilter;
import com.poms.repository.SavedFilterRepository;
import com.poms.service.ActionService;
import com.poms.service.ActionService.ActionSummary;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;

import java.time.Instant;
import java.util.List;

/** "Needs action" notifications and each user's saved filters. */
@RestController
@RequestMapping("/api")
public class ActionController {

    public record SavedFilterDto(Long id, String scope, String name, String filters, Instant createdAt) {}
    public record SavedFilterRequest(@NotBlank(message = "Name is required") @Size(max = 80) String name,
                                     @NotBlank @Size(max = 4000) String filters) {}

    private final ActionService actions;
    private final SavedFilterRepository saved;
    private final com.poms.service.LwdReminderService lwdReminders;
    private final com.poms.service.HireDateReminderService hireDateReminders;

    public ActionController(ActionService actions, SavedFilterRepository saved, com.poms.service.LwdReminderService lwdReminders,
                            com.poms.service.HireDateReminderService hireDateReminders) {
        this.actions = actions; this.saved = saved; this.lwdReminders = lwdReminders; this.hireDateReminders = hireDateReminders;
    }

    /** People resigned without a last working day that the signed-in user is due to be reminded about (the pop-up). */
    @GetMapping("/actions/lwd-reminders")
    public List<com.poms.service.LwdReminderService.DueReminder> lwdReminders() { return lwdReminders.due(); }

    public record SnoozeRequest(@jakarta.validation.constraints.NotEmpty @Size(max = 500) List<Long> employeeIds, java.time.LocalDate remindOn) {}

    /** Remind me again on a date, or in a week when no date is given. */
    @PostMapping("/actions/lwd-reminders/snooze")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void snooze(@Valid @RequestBody SnoozeRequest req) { lwdReminders.snooze(req.employeeIds(), req.remindOn()); }

    /** Positions filled before the hiring date was known that the signed-in user is due to be reminded about (the pop-up). */
    @GetMapping("/actions/hire-date-reminders")
    public List<com.poms.service.HireDateReminderService.DueReminder> hireDateReminders() { return hireDateReminders.due(); }

    /** Remind me again on a date, or in 2 days when no date is given. */
    @PostMapping("/actions/hire-date-reminders/snooze")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void snoozeHireDate(@Valid @RequestBody SnoozeRequest req) { hireDateReminders.snooze(req.employeeIds(), req.remindOn()); }

    /** People and vacancies on closed / expired / soon-ending POs; poId narrows it to one PO. */
    @GetMapping("/actions")
    public ActionSummary actions(@RequestParam(required = false) Long poId) { return actions.list(poId); }

    public record ReadRequest(@Size(max = 500) List<@Size(max = 80) String> keys) {}

    /** "Position filled" notifications the signed-in user has read: they disappear for that user only. */
    @PostMapping("/actions/filled/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void markFilledRead(@Valid @RequestBody ReadRequest req) { actions.markFilledRead(req.keys()); }

    public record KindReadRequest(@NotBlank @Size(max = 40) String kind, @Size(max = 500) List<@Size(max = 80) String> keys) {}

    /** Notifications that only inform (position filled, candidate / project changes) the signed-in user has read. */
    @PostMapping("/actions/read")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void markRead(@Valid @RequestBody KindReadRequest req) { actions.markRead(req.kind(), req.keys()); }

    @GetMapping("/saved-filters")
    public List<SavedFilterDto> list(@RequestParam(defaultValue = "dashboard") String scope, Authentication auth) {
        return saved.findByUsernameAndScopeOrderByNameAsc(auth.getName(), scope).stream().map(ActionController::dto).toList();
    }

    /** Saving under an existing name replaces that filter. */
    @PostMapping("/saved-filters")
    @ResponseStatus(HttpStatus.CREATED)
    @Transactional
    public SavedFilterDto save(@RequestParam(defaultValue = "dashboard") String scope, @Valid @RequestBody SavedFilterRequest req,
                               Authentication auth) {
        String name = req.name().trim();
        SavedFilter f = saved.findByUsernameAndScopeAndNameIgnoreCase(auth.getName(), scope, name)
                .map(existing -> { existing.setFilters(req.filters()); return existing; })
                .orElseGet(() -> new SavedFilter(auth.getName(), scope, name, req.filters()));
        if (f.getId() == null && saved.findByUsernameAndScopeOrderByNameAsc(auth.getName(), scope).size() >= 50)
            throw ApiException.rule("You can keep up to 50 saved filters. Delete one first.");
        return dto(saved.save(f));
    }

    @DeleteMapping("/saved-filters/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@PathVariable Long id, Authentication auth) {
        SavedFilter f = saved.findById(id).filter(x -> x.getUsername().equals(auth.getName()))
                .orElseThrow(() -> ApiException.notFound("Saved filter not found."));
        saved.delete(f);
    }

    private static SavedFilterDto dto(SavedFilter f) {
        return new SavedFilterDto(f.getId(), f.getScope(), f.getName(), f.getFilters(), f.getCreatedAt());
    }
}
