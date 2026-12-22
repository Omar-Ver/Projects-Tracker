package com.poms.domain;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "employees")
public class Employee {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    /** Business key (HR code), e.g. 2186 or EMP-1001. Unique; editable by admins (e.g. once HR assigns the code). */
    @Column(nullable = false, unique = true, length = 30)
    private String employeeId;
    @Column(nullable = false, length = 150)
    private String fullName;
    @Column(length = 100)
    private String shortName;
    private String email;
    @Column(unique = true)
    private String emailNormalized;
    private String phone;
    /** The company e-mail address, once given (added later from the profile). */
    private String workEmail;
    @Column(unique = true)
    private String workEmailNormalized;
    @Column(unique = true)
    private String phoneNormalized;
    /** Their LinkedIn profile, https://www.linkedin.com/in/name. */
    @Column(length = 300)
    private String linkedin;
    /** When their picture was set (null = none); the picture itself is in employee_pictures. */
    private java.time.Instant pictureAt;
    public String getLinkedin() { return linkedin; }
    public void setLinkedin(String v) { this.linkedin = v; }
    public java.time.Instant getPictureAt() { return pictureAt; }
    public void setPictureAt(java.time.Instant v) { this.pictureAt = v; }
    @Column(length = 100)
    private String team;
    @Column(length = 100)
    private String recruiter;
    /** Junior, Mid, Senior or a custom level (optional) */
    private String seniority;
    @Column(length = 30)
    private String noticePeriod;
    /** What we pay for the position after our margin is taken from the PO unit price. */
    @Column(precision = 14, scale = 2)
    private BigDecimal positionBudget;
    @Column(length = 500)
    private String resignationReason;
    /** How they left: CONTRACT_END (contract not renewed / ended) or null (resigned). Still RESIGNING / RESIGNED either way. */
    @Column(name = "exit_type", length = 20)
    private String exitType;
    /** Only for someone whose one allocation was deleted (dropped the offer): the client it was for. */
    private Long placementClientId;
    /** Blacklisted: can't be added again or re-hired without an approved request. */
    @Column(nullable = false)
    private boolean blacklisted;
    @Column(length = 500)
    private String blacklistReason;
    @Column(length = 100)
    private String blacklistedBy;
    private LocalDate blacklistedOn;
    public static final String CONTRACT_END = "CONTRACT_END";
    /** Turned the offer down before joining (kept read-only like a resigned person). */
    public static final String DROPPED = "DROPPED";
    private LocalDate resignedOn;
    /** When the Resign button was used without a last working day (reminders start the month after). */
    @Column(name = "resignation_recorded_on")
    private LocalDate resignationRecordedOn;
    @Column(length = 2000)
    private String notes;
    @Column(name = "job_role", nullable = false)
    private String role;
    @Column(nullable = false)
    private LocalDate hireDate;
    private LocalDate lastWorkingDay;
    /** When the current employment contract ends (null = not tracked; renewals fall back to the PO end date). */
    private LocalDate contractEndDate;
    /** The Employee ID was made up by the system (auto-generated / import placeholder) and still needs the real HR code. */
    @Column(nullable = false)
    private boolean systemEmployeeId;
    /** The hiring date isn't known yet: hireDate holds a placeholder; they hold their position but aren't on the PO line. */
    @Column(nullable = false)
    private boolean hireDatePending;
    @Enumerated(EnumType.STRING) @Column(nullable = false)
    private EmployeeStatus status = EmployeeStatus.HIRED;
    @Column(precision = 14, scale = 2)
    private BigDecimal monthlySalary;
    @Column(length = 2000)
    private String skills;
    private Integer experienceYears;
    private Boolean replacementRequested;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    @Column(nullable = false)
    private Instant updatedAt = Instant.now();

    protected Employee() {}
    public Employee(String employeeId) { this.employeeId = employeeId; }

    @PreUpdate void touch() { updatedAt = Instant.now(); }

    public Long getId() { return id; }
    public String getEmployeeId() { return employeeId; }
    public void setEmployeeId(String employeeId) { this.employeeId = employeeId; }
    public String getShortName() { return shortName; }
    public void setShortName(String v) { this.shortName = v; }
    public String getTeam() { return team; }
    public void setTeam(String v) { this.team = v; }
    public String getRecruiter() { return recruiter; }
    public void setRecruiter(String v) { this.recruiter = v; }
    public String getSeniority() { return seniority; }
    public void setSeniority(String v) { this.seniority = v; }
    public String getNoticePeriod() { return noticePeriod; }
    public void setNoticePeriod(String v) { this.noticePeriod = v; }
    public BigDecimal getPositionBudget() { return positionBudget; }
    public void setPositionBudget(BigDecimal v) { this.positionBudget = v; }
    public String getResignationReason() { return resignationReason; }
    public void setResignationReason(String v) { this.resignationReason = v; }
    public LocalDate getResignedOn() { return resignedOn; }
    public LocalDate getResignationRecordedOn() { return resignationRecordedOn; }
    public void setResignationRecordedOn(LocalDate v) { this.resignationRecordedOn = v; }
    public void setResignedOn(LocalDate v) { this.resignedOn = v; }
    public String getNotes() { return notes; }
    public void setNotes(String v) { this.notes = v; }
    public String getFullName() { return fullName; }
    public void setFullName(String fullName) { this.fullName = fullName; }
    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }
    public String getEmailNormalized() { return emailNormalized; }
    public String getWorkEmail() { return workEmail; }
    public void setWorkEmail(String v) { this.workEmail = v; }
    public String getWorkEmailNormalized() { return workEmailNormalized; }
    public void setWorkEmailNormalized(String v) { this.workEmailNormalized = v; }
    public void setEmailNormalized(String v) { this.emailNormalized = v; }
    public String getPhone() { return phone; }
    public void setPhone(String phone) { this.phone = phone; }
    public String getPhoneNormalized() { return phoneNormalized; }
    public void setPhoneNormalized(String v) { this.phoneNormalized = v; }
    public String getRole() { return role; }
    public void setRole(String role) { this.role = role; }
    public LocalDate getHireDate() { return hireDate; }
    public void setHireDate(LocalDate hireDate) { this.hireDate = hireDate; }
    public LocalDate getLastWorkingDay() { return lastWorkingDay; }
    public void setLastWorkingDay(LocalDate lastWorkingDay) { this.lastWorkingDay = lastWorkingDay; }
    public EmployeeStatus getStatus() { return status; }
    public void setStatus(EmployeeStatus status) { this.status = status; }
    public BigDecimal getMonthlySalary() { return monthlySalary; }
    public void setMonthlySalary(BigDecimal monthlySalary) { this.monthlySalary = monthlySalary; }
    public String getSkills() { return skills; }
    public void setSkills(String skills) { this.skills = skills; }
    public Integer getExperienceYears() { return experienceYears; }
    public void setExperienceYears(Integer experienceYears) { this.experienceYears = experienceYears; }
    public Boolean getReplacementRequested() { return replacementRequested; }
    public void setReplacementRequested(Boolean v) { this.replacementRequested = v; }
    public boolean isSystemEmployeeId() { return systemEmployeeId; }
    public void setSystemEmployeeId(boolean v) { this.systemEmployeeId = v; }
    public boolean isHireDatePending() { return hireDatePending; }
    public void setHireDatePending(boolean v) { this.hireDatePending = v; }
    /** Hired but the hire date is still ahead. */
    public boolean isWaitingToJoin(LocalDate today) { return status == EmployeeStatus.HIRED && (hireDatePending || (hireDate != null && hireDate.isAfter(today))); }
    /** Status shown to users: HIRED people whose hire date is ahead are WAITING_TO_JOIN. */
    public String displayStatus(LocalDate today) { return isWaitingToJoin(today) ? "WAITING_TO_JOIN" : status.name(); }
    public void setPlacementClientId(Long v) { this.placementClientId = v; }
    public String getExitType() { return exitType; }
    public void setExitType(String v) { this.exitType = v; }
    public boolean isContractEnd() { return CONTRACT_END.equals(exitType) && status != EmployeeStatus.HIRED; }
    public boolean isDropped() { return DROPPED.equals(exitType) && status == EmployeeStatus.RESIGNED; }
    public boolean isBlacklisted() { return blacklisted; }
    public String getBlacklistReason() { return blacklistReason; }
    public String getBlacklistedBy() { return blacklistedBy; }
    public LocalDate getBlacklistedOn() { return blacklistedOn; }
    public void blacklist(String reason, String by, LocalDate on) { blacklisted = true; blacklistReason = reason; blacklistedBy = by; blacklistedOn = on; }
    public void clearBlacklist() { blacklisted = false; blacklistReason = null; blacklistedBy = null; blacklistedOn = null; }
    /** For people to read: like displayStatus, but a contract that ended shows as CONTRACT_ENDING / CONTRACT_ENDED (still counted as resigning / resigned). */
    public String statusLabel(LocalDate today) {
        if (isDropped()) return "DROPPED";
        if (isContractEnd()) return status == EmployeeStatus.RESIGNED ? "CONTRACT_ENDED" : "CONTRACT_ENDING";
        return displayStatus(today);
    }
    public LocalDate getContractEndDate() { return contractEndDate; }
    public void setContractEndDate(LocalDate v) { this.contractEndDate = v; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
