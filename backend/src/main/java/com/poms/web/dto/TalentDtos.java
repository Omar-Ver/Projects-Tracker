package com.poms.web.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.*;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

/** The Talent Pool: open positions and the candidates for them. No prices or names of people who left; the budget only for those who may see position budgets. */
public final class TalentDtos {
    private TalentDtos() {}

    /** farewells: positions whose candidate joined and that this user has not been told about; they are among the positions (gone) only for whoever may watch. */
    public record Board(List<Position> positions, List<Candidate> candidates, Rules rules, String currency, List<Long> farewells, boolean watches) {}

    /** mandatory: interview and HR assessment must be passed to accept. The limits: days before something shows as waiting too long. */
    public record Rules(boolean mandatory, int positionDays, int candidateDays, int discardedKeptDays, String vanishTime) {}

    public record Position(Long id, String code, String title, Long projectId, String project, boolean onHold, boolean replacement,
                           boolean poMissing, LocalDate availableFrom, int daysOpen, String team, String client, java.math.BigDecimal budget,
                           /* the level it asks for, null = not known */ String seniority,
                           /* someone is accepted: see Joining */ Joining joining) {}

    /**
     * Where the accepted candidate of a position stands. onboarded = the hiring form is saved; more = others may still be added, as an exception.
     * vanishIn: seconds until the joining day's vanishing time (0 or less = passed; null = no date yet). gone = they joined, only the farewell is left.
     */
    public record Joining(boolean onboarded, LocalDate date, boolean more, String reason, Long vanishIn, boolean gone) {}

    public record Candidate(Long id, String code, String fullName, String role, String email, String phone, Integer experienceYears, List<String> skills,
                            String linkedin, Instant pictureAt, Assessment tech, Assessment hr, String pipelineTitle, LocalDate availableFrom,
                            /* days left before a discarded candidate is deleted for good; null = not discarded */ Integer discardedDaysLeft,
                            List<Application> applications, List<File> files,
                            /* only for those who may see salaries or add candidates */ java.math.BigDecimal expectedSalary,
                            /* added by whoever is looking */ boolean addedByMe,
                            /* null = the same as the position */ String seniority,
                            /* the hiring form is saved: nothing about them changes here any more */ boolean hired,
                            /* only for those who may see employees */ Long employeeId) {}

    public record Application(Long vacancyId, String status, String reason, int daysWaiting, String clientStatus,
                              /* put on the position on, and counted until: the day they were rejected, else today */ LocalDate assignedOn, LocalDate until) {}

    public record Assessment(String result, Integer score, String notes, String by, Instant at) {}

    public record File(Long id, String purpose, String kind, String fileName, String contentType, long sizeBytes, String uploadedBy, Instant uploadedAt) {}

    public record AssessmentRequest(@Pattern(regexp = "PASSED|FAILED", message = "Choose Passed or Failed") String result,
                                    @Min(1) @Max(5) Integer score, @Size(max = 2000, message = "At most 2,000 characters") String notes) {}

    public record CandidateRequest(@NotBlank(message = "Enter their name") @Size(max = 150) String fullName,
                                   @Size(max = 150) String role,
                                   @Email(message = "Invalid e-mail address") @Size(max = 255) String email,
                                   @Pattern(regexp = "^$|^[+0-9()\\-\\s.]{7,25}$", message = "Invalid phone number") String phone,
                                   @Min(0) @Max(60) Integer experienceYears, @Size(max = 2000) String skills, @Size(max = 300) String linkedin,
                                   @Valid AssessmentRequest tech, @Valid AssessmentRequest hr,
                                   /* only when adding: the positions; none = into the pipeline, under this title */ List<@NotNull Long> vacancyIds,
                                   @Size(max = 150) String pipelineTitle, LocalDate availableFrom,
                                   @DecimalMin(value = "0", message = "Enter an amount of 0 or more") @Digits(integer = 12, fraction = 2, message = "Enter a valid amount") java.math.BigDecimal expectedSalary,
                                   @Size(max = 50) String seniority) {}

    public record ClientStatusRequest(@Size(max = 60, message = "At most 60 characters") String status) {}

    /** undo: puts back what was just taken off, so the waiting days continue. */
    public record PositionsRequest(@NotEmpty(message = "Pick at least one position") List<@NotNull Long> vacancyIds, boolean undo) {}

    /** then: PIPELINE (with title / availableFrom) or DISCARD; used only when no other position is left. */
    public record RejectRequest(@NotEmpty List<@NotNull Long> vacancyIds, @Size(max = 200) String reason,
                                @Pattern(regexp = "PIPELINE|DISCARD") String then, @Size(max = 150) String title, LocalDate availableFrom) {}

    /** No date = not known yet. */
    public record JoinDateRequest(LocalDate date) {}
    public record MoreRequest(boolean open, @Size(max = 200, message = "At most 200 characters") String reason) {}
    public record SeenRequest(@NotNull @Size(max = 500) List<@NotNull Long> vacancyIds) {}

    public record PipelineRequest(@Size(max = 150) String title, LocalDate availableFrom) {}

    /** What the hiring form starts from. */
    public record HirePrefill(Long candidateId, Long vacancyId, String fullName, String email, String phone, String role, Integer experienceYears,
                              String skills, String linkedin, String cvFileName, java.math.BigDecimal expectedSalary,
                              /* their own, else the position's */ String seniority, LocalDate joinDate) {}

    /** A CV read for a new candidate, and whether they are in the pool already. */
    public record ReadCv(SystemDtos.ParsedResume cv, Known known) {}
    public record Known(Long id, String fullName, boolean discarded) {}

    /** Saved set-ups of the candidate table, and the colleagues one can be shared with. */
    public record SavedTables(List<SavedTable> tables, List<Colleague> people) {}
    /** people: only told to its owner. first = the one this user starts with. */
    public record SavedTable(Long id, String name, String setup, boolean mine, String owner, boolean everyone, List<Long> people, boolean first, boolean canDelete) {}
    public record Colleague(Long id, String fullName) {}
    public record TableRequest(@NotBlank(message = "Give it a name") @Size(max = 80) String name,
                               @NotBlank @Size(max = 8000, message = "The text above the table is too long to save") String setup,
                               boolean everyone, @Size(max = 200) List<@NotNull Long> people) {}
    public record StartWithRequest(Long id) {}

    public record LinkedinRequest(@Size(max = 300) String linkedin) {}
}
