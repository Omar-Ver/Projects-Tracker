package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;
import java.time.LocalDate;

/** Someone in the Talent Pool: not an employee until they are hired through the hiring form. */
@Entity
@Table(name = "talent_candidates")
public class TalentCandidate {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Version
    private long version;
    @Column(nullable = false, length = 150)
    private String fullName;
    @Column(length = 150)
    private String role;
    private String email;
    private String emailNormalized;
    @Column(length = 40)
    private String phone;
    @Column(length = 40)
    private String phoneNormalized;
    private Integer experienceYears;
    @Column(length = 2000)
    private String skills;
    @Column(length = 300)
    private String linkedin;
    /** When their picture was set (null = none); also changes the picture's address, so browsers may keep it. */
    private Instant pictureAt;

    /** An assessment: PASSED or FAILED, a score of 1 to 5 and notes. */
    @Embeddable
    public static class Assessment {
        @Column(length = 10) private String result;
        private Integer score;
        @Column(length = 2000) private String notes;
        @Column(name = "given_by", length = 100) private String by;
        @Column(name = "given_at") private Instant at;
        protected Assessment() {}
        public Assessment(String result, Integer score, String notes, String by) { this.result = result; this.score = score; this.notes = notes; this.by = by; this.at = Instant.now(); }
        public String getResult() { return result; }
        public Integer getScore() { return score; }
        public String getNotes() { return notes; }
        public String getBy() { return by; }
        public Instant getAt() { return at; }
        public boolean passed() { return "PASSED".equals(result); }
    }

    @Embedded
    @AttributeOverride(name = "result", column = @Column(name = "tech_result", length = 10))
    @AttributeOverride(name = "score", column = @Column(name = "tech_score"))
    @AttributeOverride(name = "notes", column = @Column(name = "tech_notes", length = 2000))
    @AttributeOverride(name = "by", column = @Column(name = "tech_by", length = 100))
    @AttributeOverride(name = "at", column = @Column(name = "tech_at"))
    private Assessment tech;
    @Embedded
    @AttributeOverride(name = "result", column = @Column(name = "hr_result", length = 10))
    @AttributeOverride(name = "score", column = @Column(name = "hr_score"))
    @AttributeOverride(name = "notes", column = @Column(name = "hr_notes", length = 2000))
    @AttributeOverride(name = "by", column = @Column(name = "hr_by", length = 100))
    @AttributeOverride(name = "at", column = @Column(name = "hr_at"))
    private Assessment hr;

    /** The job title they wait under while they are on no position. */
    @Column(length = 150)
    private String pipelineTitle;
    private LocalDate availableFrom;
    /** Asked for, a month; their current salary once hired. */
    @Column(precision = 14, scale = 2)
    private java.math.BigDecimal expectedSalary;
    /** Their own level; null = the same as the position they are on. */
    @Column(length = 50)
    private String seniority;
    private Instant discardedAt;
    @Column(length = 100)
    private String discardedBy;
    /** Who they became once hired. Emptied by the database if that employee is deleted, which puts them back as accepted. */
    @ManyToOne(fetch = FetchType.LAZY)
    @JoinColumn(name = "hired_employee_id")
    private Employee hiredEmployee;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    @Column(length = 100)
    private String createdBy;

    protected TalentCandidate() {}
    public TalentCandidate(String fullName, String createdBy) { this.fullName = fullName; this.createdBy = createdBy; }

    /** Named in the history instead of the person, so nothing personal stays there after they are deleted. */
    public String getCode() { return String.format("TAL-%04d", id); }
    public Long getId() { return id; }
    public String getFullName() { return fullName; }
    public void setFullName(String v) { this.fullName = v; }
    public String getRole() { return role; }
    public void setRole(String v) { this.role = v; }
    public String getEmail() { return email; }
    public String getEmailNormalized() { return emailNormalized; }
    public void setEmail(String v, String normalized) { this.email = v; this.emailNormalized = normalized; }
    public String getPhone() { return phone; }
    public String getPhoneNormalized() { return phoneNormalized; }
    public void setPhone(String v, String normalized) { this.phone = v; this.phoneNormalized = normalized; }
    public Integer getExperienceYears() { return experienceYears; }
    public void setExperienceYears(Integer v) { this.experienceYears = v; }
    public String getSkills() { return skills; }
    public void setSkills(String v) { this.skills = v; }
    public String getLinkedin() { return linkedin; }
    public void setLinkedin(String v) { this.linkedin = v; }
    public Instant getPictureAt() { return pictureAt; }
    public void setPictureAt(Instant v) { this.pictureAt = v; }
    public Assessment getTech() { return tech; }
    public void setTech(Assessment v) { this.tech = v; }
    public Assessment getHr() { return hr; }
    public void setHr(Assessment v) { this.hr = v; }
    public String getPipelineTitle() { return pipelineTitle; }
    public void setPipelineTitle(String v) { this.pipelineTitle = v; }
    public java.math.BigDecimal getExpectedSalary() { return expectedSalary; }
    public void setExpectedSalary(java.math.BigDecimal v) { this.expectedSalary = v; }
    public String getSeniority() { return seniority; }
    public void setSeniority(String v) { this.seniority = v; }
    public LocalDate getAvailableFrom() { return availableFrom; }
    public void setAvailableFrom(LocalDate v) { this.availableFrom = v; }
    public Instant getDiscardedAt() { return discardedAt; }
    public String getDiscardedBy() { return discardedBy; }
    public void discard(String by) { this.discardedAt = Instant.now(); this.discardedBy = by; }
    public void restore() { this.discardedAt = null; this.discardedBy = null; }
    public Employee getHiredEmployee() { return hiredEmployee; }
    public void setHiredEmployee(Employee e) { this.hiredEmployee = e; }
    public Instant getCreatedAt() { return createdAt; }
    public String getCreatedBy() { return createdBy; }
}
