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
    /** Business key, e.g. EMP-1001. Unique and immutable once created. */
    @Column(nullable = false, unique = true, length = 30, updatable = false)
    private String employeeId;
    @Column(nullable = false, length = 150)
    private String fullName;
    @Column(nullable = false)
    private String email;
    @Column(nullable = false, unique = true)
    private String emailNormalized;
    @Column(nullable = false)
    private String phone;
    @Column(nullable = false, unique = true)
    private String phoneNormalized;
    @Column(name = "job_role", nullable = false)
    private String role;
    @Column(nullable = false)
    private LocalDate hireDate;
    private LocalDate lastWorkingDay;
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
    public String getFullName() { return fullName; }
    public void setFullName(String fullName) { this.fullName = fullName; }
    public String getEmail() { return email; }
    public void setEmail(String email) { this.email = email; }
    public String getEmailNormalized() { return emailNormalized; }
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
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
