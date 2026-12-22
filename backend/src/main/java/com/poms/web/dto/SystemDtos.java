package com.poms.web.dto;

import jakarta.validation.constraints.NotNull;

import java.time.LocalDate;
import java.util.List;
import java.util.Map;

/** System date simulator, lifecycle job results and resume parsing. */
public final class SystemDtos {
    private SystemDtos() {}

    public record SystemDateResponse(LocalDate systemDate, LocalDate realDate, boolean simulated, boolean simulationAllowed) {}

    public record SetDateRequest(@NotNull LocalDate date) {}

    public record LifecycleResult(LocalDate runDate, List<String> resignedEmployeeIds, List<String> messages) {}

    public record SystemDateChange(SystemDateResponse date, LifecycleResult lifecycle) {}

    public record ParsedResume(String fileName, String fullName, String email, String phone, String role,
                               Integer experienceYears, List<String> skills, String textPreview,
                               Map<String, String> conflicts, List<String> warnings,
                               /** how the years of experience were worked out (jobs added up, internships left out) */ String experienceNote,
                               /** their LinkedIn profile, from the CV's links or text */ String linkedin) {}
}
