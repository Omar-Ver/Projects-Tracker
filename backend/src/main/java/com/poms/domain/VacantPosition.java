package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

/**
 * An open slot on a PO line item, created when a departing employee needs a replacement, or opened by hand.
 * A position opened before its PO arrives has no line item yet ("PO missing"): it belongs to its project only
 * until a PO line is assigned.
 */
@Entity
@Table(name = "vacant_positions")
public class VacantPosition {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "line_item_id")
    private PoLineItem lineItem;
    @Column(precision = 14, scale = 2)
    private BigDecimal monthlyRate;
    @Column(name = "job_role", nullable = false)
    private String role;
    @Enumerated(EnumType.STRING) @Column(nullable = false)
    private VacancyStatus status = VacancyStatus.OPEN;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "vacated_by_employee_id")
    private Employee vacatedBy;
    private LocalDate availableFrom;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "filled_by_employee_id")
    private Employee filledBy;
    private LocalDate filledAt;
    /** When the fill was recorded (filledAt is the hire date); drives the "position filled" notification. */
    private java.time.Instant filledRecordedAt;
    @Column(precision = 14, scale = 2)
    private BigDecimal positionBudget;
    /** Recruiting notes, e.g. "2 | Pending feedback" or "CVs required". */
    @Column(length = 500)
    private String notes;
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "project_id")
    private Project project;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    // why, when and by whom it was cancelled (null unless cancelled)
    @Column(length = 500)
    private String cancelReason;
    private Instant cancelledAt;
    @Column(length = 100)
    private String cancelledBy;

    // on hold: the current hold's start, days of earlier holds, and the reason
    private LocalDate holdSince;
    @Column(nullable = false)
    private int heldDays = 0;
    @Column(length = 500)
    private String holdReason;
    @Column(length = 100)
    private String heldBy;
    @Column(length = 100)
    private String team;
    /** The level asked for, when it was chosen; see {@link #level()}. */
    @Column(length = 50)
    private String seniority;

    /** The candidate this position was requested for from their profile (null = anyone). */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "requested_for_employee_id")
    private Employee requestedFor;

    /** Someone worked on it before their PO started: since when, and their temporary unit price for those days. */
    private LocalDate waitedFrom;
    @Column(precision = 14, scale = 2)
    private BigDecimal temporaryRate;

    public LocalDate getWaitedFrom() { return waitedFrom; }
    public BigDecimal getTemporaryRate() { return waitedFrom == null ? monthlyRate : temporaryRate; }
    public void setTemporaryRate(BigDecimal rate) { if (waitedFrom == null) monthlyRate = rate; else temporaryRate = rate; }
    /** Their PO starts later than they did: remembers the days before it, at the temporary price. */
    public void keepWaiting(LocalDate from, BigDecimal rate) { this.waitedFrom = from; this.temporaryRate = rate; }

    public Employee getRequestedFor() { return requestedFor; }
    public void setRequestedFor(Employee e) { this.requestedFor = e; }

    public void setSeniority(String v) { this.seniority = v == null || v.isBlank() ? null : v.trim(); }

    private static final java.util.regex.Pattern LEVEL = java.util.regex.Pattern.compile("(?i)(?<![\\p{L}\\p{N}])(senior|junior|sr|jr|mid)(?![\\p{L}\\p{N}])");

    /** The level whoever fills it comes in at: the one chosen, else the one in the title, else that of the person who left. Null: not known. */
    public String level() {
        if (seniority != null) return seniority;
        java.util.Set<String> inTitle = new java.util.HashSet<>();
        var m = LEVEL.matcher(role == null ? "" : role);
        while (m.find()) inTitle.add(switch (Character.toLowerCase(m.group(1).charAt(0))) { case 's' -> "Senior"; case 'j' -> "Junior"; default -> "Mid"; });
        if (inTitle.size() == 1) return inTitle.iterator().next();
        String left = vacatedBy == null ? null : vacatedBy.getSeniority();
        return left == null || left.isBlank() ? null : left;
    }

    public String getTeam() { return team; }
    public void setTeam(String team) { this.team = team == null || team.isBlank() ? null : team.trim(); }

    public void cancel(String reason, String by) { cancel(reason, by, LocalDate.now()); }

    public void cancel(String reason, String by, LocalDate on) {
        endHold(on);
        this.status = VacancyStatus.CANCELLED; this.cancelReason = reason; this.cancelledAt = Instant.now(); this.cancelledBy = by;
    }

    /** Pauses recruiting from {@code on}: the slot stays reserved but it can't be filled until resumed. */
    public void hold(LocalDate on, String reason, String by) {
        this.status = VacancyStatus.ON_HOLD; this.holdSince = on; this.holdReason = reason; this.heldBy = by;
    }

    /** Back to open on {@code on}; the days held are added to the total. */
    public void resume(LocalDate on) {
        endHold(on);
        this.status = VacancyStatus.OPEN;
    }

    /** Closes the current hold (if any) on {@code on}, adding its days to the total. */
    private void endHold(LocalDate on) {
        if (holdSince == null) return;
        heldDays += (int) Math.max(0, java.time.temporal.ChronoUnit.DAYS.between(holdSince, on));
        holdSince = null;
    }

    /** Days held so far, the current hold included up to {@code today}. */
    public int heldDaysUntil(LocalDate today) {
        return heldDays + (holdSince == null ? 0 : (int) Math.max(0, java.time.temporal.ChronoUnit.DAYS.between(holdSince, today)));
    }

    public LocalDate getHoldSince() { return holdSince; }
    public String getHoldReason() { return holdReason; }
    public String getHeldBy() { return heldBy; }
    public String getCancelReason() { return cancelReason; }
    public Instant getCancelledAt() { return cancelledAt; }
    public String getCancelledBy() { return cancelledBy; }

    /** The budget set on the position; until one is, that of the person it replaces, else its PO line's. Null: none is known. */
    public BigDecimal getPositionBudget() {
        if (positionBudget != null) return positionBudget;
        if (vacatedBy != null && vacatedBy.getPositionBudget() != null) return vacatedBy.getPositionBudget();
        return lineItem == null ? null : lineItem.getPositionBudget();
    }
    public void setPositionBudget(BigDecimal v) { this.positionBudget = v; }
    public String getNotes() { return notes; }
    public Project getProject() { return project; }
    public void setProject(Project project) { this.project = project; }
    public Project effectiveProject() {
        if (project != null) return project;
        return lineItem == null ? null : lineItem.getPurchaseOrder().getProject();
    }
    /** False while the position is waiting for its PO. */
    public boolean hasPo() { return lineItem != null; }
    /** Puts the position on a PO line (when its PO arrives). */
    public void setLineItem(PoLineItem lineItem) {
        this.lineItem = lineItem;
        if (lineItem == null) keepWaiting(null, null);   // waits for a PO again
    }
    public void setNotes(String v) { this.notes = v; }

    protected VacantPosition() {}
    public VacantPosition(PoLineItem lineItem, BigDecimal monthlyRate, String role, Employee vacatedBy, LocalDate availableFrom) {
        this.lineItem = lineItem; this.monthlyRate = monthlyRate; this.role = role;
        this.vacatedBy = vacatedBy; this.availableFrom = availableFrom;
        // a replacement is for the same team as the person leaving
        if (vacatedBy != null) this.team = vacatedBy.getTeam();
        // ... and on the same budget, kept from now on whatever happens to theirs later
        if (vacatedBy != null) this.positionBudget = vacatedBy.getPositionBudget();
    }

    public void fill(Employee employee, LocalDate date) {
        endHold(date != null ? date : LocalDate.now());
        this.status = VacancyStatus.FILLED; this.filledBy = employee; this.filledAt = date;
        this.filledRecordedAt = java.time.Instant.now();
    }

    /** Someone already working goes on in this position: filled, but nobody new to tell people about. */
    public void holdFor(Employee employee, LocalDate from) { fill(employee, from); this.filledRecordedAt = null; }

    /** Merge: the person who filled it is now the kept employee record (status and date unchanged). */
    public void fillBy(Employee employee) { this.filledBy = employee; }

    /** Undo a fill (used when the hire who filled it is deleted). */
    public void reopen() { this.status = VacancyStatus.OPEN; this.filledBy = null; this.filledAt = null; this.filledRecordedAt = null; keepWaiting(null, null); }

    public Long getId() { return id; }
    /** The position's ID as people see it, e.g. POS-0063: given once, the same in every status, never used again. */
    public String getCode() { return code(id); }
    public static String code(Long id) { return id == null ? null : String.format("POS-%04d", id); }
    public PoLineItem getLineItem() { return lineItem; }
    public BigDecimal getMonthlyRate() { return monthlyRate; }
    public String getRole() { return role; }
    public VacancyStatus getStatus() { return status; }
    public void setStatus(VacancyStatus status) { this.status = status; }
    public Employee getVacatedBy() { return vacatedBy; }
    public void setVacatedBy(Employee vacatedBy) { this.vacatedBy = vacatedBy; }
    public void setMonthlyRate(BigDecimal monthlyRate) { this.monthlyRate = monthlyRate; }
    public void setRole(String role) { this.role = role; }
    public LocalDate getAvailableFrom() { return availableFrom; }
    /** Replaces someone who resigned before their last working day was known: starts once that date is set. */
    public boolean waitsForLeaverDate() { return availableFrom == null && vacatedBy != null && vacatedBy.getLastWorkingDay() == null; }
    public void setAvailableFrom(LocalDate availableFrom) { this.availableFrom = availableFrom; }
    public Employee getFilledBy() { return filledBy; }
    public LocalDate getFilledAt() { return filledAt; }
    public java.time.Instant getFilledRecordedAt() { return filledRecordedAt; }
    public Instant getCreatedAt() { return createdAt; }
}
