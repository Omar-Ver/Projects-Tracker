package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

/** A candidate of the Talent Pool on one position. Removed with either of them. */
@Entity
@Table(name = "talent_applications")
public class TalentApplication {
    /** LEFT: taken off by hand. CLOSED: left because they were accepted for another position. */
    public enum Status { IN, REJECTED, ACCEPTED, LEFT, CLOSED }

    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "candidate_id", nullable = false)
    private Long candidateId;
    @Column(name = "vacancy_id", nullable = false)
    private Long vacancyId;
    @Enumerated(EnumType.STRING) @Column(nullable = false, length = 10)
    private Status status = Status.IN;
    @Column(length = 200)
    private String reason;
    /** Where the client stands on them for this position, in the words chosen. */
    @Column(length = 60)
    private String clientStatus;
    /** In the running since: what the waiting days are counted from. */
    @Column(nullable = false)
    private Instant since = Instant.now();
    @Column(length = 100)
    private String decidedBy;
    private Instant decidedAt;
    /** CLOSED: the acceptance that closed it. */
    private Long closedBy;
    /** ACCEPTED: when they are expected to join, until they are onboarded; then the employee's hiring date counts. */
    private java.time.LocalDate joinDate;
    /** ACCEPTED: more candidates may still be added to the position, as an exception. */
    @Column(nullable = false)
    private boolean moreOpen;
    @Column(length = 200)
    private String moreReason;
    /** ACCEPTED: when the hiring form was saved for them. */
    private Instant hiredAt;

    protected TalentApplication() {}
    public TalentApplication(Long candidateId, Long vacancyId) { this.candidateId = candidateId; this.vacancyId = vacancyId; }

    /** Back in the running; keepWaiting = an undo, so the waiting days go on from where they were. */
    public void reopen(boolean keepWaiting) {
        status = Status.IN; reason = null; decidedBy = null; decidedAt = null; closedBy = null;
        joinDate = null; moreOpen = false; moreReason = null; hiredAt = null;
        if (!keepWaiting) { since = Instant.now(); clientStatus = null; }
    }
    public void decide(Status s, String why, String by) { status = s; reason = why; decidedBy = by; decidedAt = Instant.now(); }
    public void closeFor(Long acceptance, String by) { decide(Status.CLOSED, null, by); closedBy = acceptance; }

    public Long getId() { return id; }
    public Long getCandidateId() { return candidateId; }
    public Long getVacancyId() { return vacancyId; }
    public Status getStatus() { return status; }
    public String getReason() { return reason; }
    public String getClientStatus() { return clientStatus; }
    public void setClientStatus(String v) { this.clientStatus = v; }
    public Instant getSince() { return since; }
    public String getDecidedBy() { return decidedBy; }
    public Instant getDecidedAt() { return decidedAt; }
    public Long getClosedBy() { return closedBy; }
    public java.time.LocalDate getJoinDate() { return joinDate; }
    public void setJoinDate(java.time.LocalDate v) { this.joinDate = v; }
    public boolean isMoreOpen() { return moreOpen; }
    public String getMoreReason() { return moreReason; }
    public void openToMore(boolean yes, String reason) { this.moreOpen = yes; this.moreReason = yes ? reason : null; }
    public Instant getHiredAt() { return hiredAt; }
    public void setHiredAt(Instant v) { this.hiredAt = v; }
}
