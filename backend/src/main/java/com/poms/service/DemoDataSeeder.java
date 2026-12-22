package com.poms.service;

import com.poms.config.AppProperties;
import com.poms.domain.*;
import com.poms.repository.*;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.CommandLineRunner;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.YearMonth;

/**
 * Seeds a realistic demo dataset on first start (empty database). Dates are relative to today, so the
 * demo always contains: a RESIGNING employee with an open replacement vacancy, a RESIGNED employee,
 * a PO transfer (history log), a mid-month hire, and a mid-month resignation + backfill handover
 * in the previous month (visible on last month's invoice).
 * Disable with SEED_DEMO_DATA=false.
 */
@Component
@Order(1)
public class DemoDataSeeder implements CommandLineRunner {

    private static final Logger log = LoggerFactory.getLogger(DemoDataSeeder.class);

    private final AppProperties props;
    private final ProjectRepository projects;
    @org.springframework.beans.factory.annotation.Autowired
    private com.poms.repository.ClientRepository clients;
    private final PurchaseOrderRepository orders;
    private final EmployeeRepository employees;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;

    public DemoDataSeeder(AppProperties props, ProjectRepository projects, PurchaseOrderRepository orders,
                          EmployeeRepository employees, PoAssignmentRepository assignments, VacantPositionRepository vacancies) {
        this.props = props; this.projects = projects; this.orders = orders;
        this.employees = employees; this.assignments = assignments; this.vacancies = vacancies;
    }

    @Override
    @Transactional
    public void run(String... args) {
        if (!props.seedDemoData() || projects.count() > 0) return;
        LocalDate t = LocalDate.now();
        YearMonth now = YearMonth.from(t);
        YearMonth prev = now.minusMonths(1);

        Project atlas = projects.save(new Project("Atlas Digital Banking", "Northwind Bank", "Retail banking platform modernisation"));
        Project helios = projects.save(new Project("Helios ERP Migration", "Contoso Manufacturing", "SAP S/4HANA migration programme"));
        Project orion = projects.save(new Project("Orion Data Platform", "Fabrikam Retail", "Cloud data lakehouse and analytics"));
        // each demo project under its own client record
        for (Project p : java.util.List.of(atlas, helios, orion)) p.setClient(clients.save(new com.poms.domain.Client(p.getClientName())));

        PurchaseOrder po1 = po("PO-" + t.getYear() + "-001", atlas, now.minusMonths(10).atDay(1), now.plusMonths(13).atEndOfMonth());
        PoLineItem java = line(po1, "10", "Senior Java Developer", 9000, 3);
        PoLineItem react = line(po1, "20", "React Frontend Developer", 7500, 2);
        PoLineItem qa = line(po1, "30", "QA Automation Engineer", 6000, 1);
        orders.save(po1);

        PurchaseOrder po2 = po("PO-" + t.getYear() + "-002", helios, now.minusMonths(8).atDay(1), now.plusMonths(15).atEndOfMonth());
        PoLineItem sap = line(po2, "10", "SAP S/4HANA Consultant", 11000, 2);
        PoLineItem ba = line(po2, "20", "Business Analyst", 6500, 1);
        orders.save(po2);

        PurchaseOrder po3 = po("PO-" + t.getYear() + "-003", orion, now.minusMonths(6).atDay(1), now.plusMonths(7).atEndOfMonth());
        PoLineItem data = line(po3, "10", "Data Engineer", 8500, 2);
        PoLineItem devops = line(po3, "20", "DevOps Engineer", 8000, 1);
        orders.save(po3);

        // --- active staff
        Employee sarah = emp("EMP-1001", "Sarah Mitchell", "sarah.mitchell@example.com", "+1 (555) 010-1001", "Senior Java Developer", po1.getStartDate(), 7200, "Java, Spring Boot, Kafka, PostgreSQL", 9);
        assign(sarah, java, po1.getStartDate());
        Employee david = emp("EMP-1002", "David Chen", "david.chen@example.com", "+1 555 010 1002", "Senior Java Developer", now.minusMonths(3).atDay(15), 7000, "Java, Microservices, AWS, Docker", 7);
        assign(david, java, david.getHireDate());
        Employee james = emp("EMP-1004", "James O'Connor", "james.oconnor@example.com", "+44 20 7946 0104", "QA Automation Engineer", now.minusMonths(8).atDay(1), 4800, "Selenium, Cypress, Java, CI/CD", 5);
        assign(james, qa, james.getHireDate());
        Employee fatima = emp("EMP-1005", "Fatima Al-Sayed", "fatima.alsayed@example.com", "+971 50 123 1005", "SAP S/4HANA Consultant", po2.getStartDate(), 8800, "SAP S/4HANA, ABAP, SAP FI/CO", 11);
        assign(fatima, sap, po2.getStartDate());
        Employee ahmed = emp("EMP-1008", "Ahmed Hassan", "ahmed.hassan@example.com", "+20 100 555 1008", "DevOps Engineer", prev.atDay(10), 6400, "Kubernetes, Terraform, AWS, Jenkins", 6);
        assign(ahmed, devops, ahmed.getHireDate());

        // --- transfer: Elena moved from Atlas (Java line) to Orion (Data line) -> PO history log
        Employee elena = emp("EMP-1007", "Elena Rossi", "elena.rossi@example.com", "+39 06 555 1007", "Data Engineer", po1.getStartDate(), 6800, "Python, Spark, Airflow, Snowflake, SQL", 8);
        PoAssignment first = assign(elena, java, po1.getStartDate());
        first.close(po3.getStartDate().minusDays(1), "TRANSFERRED");
        assign(elena, data, po3.getStartDate());

        // --- resigning now, replacement requested -> open vacancy on PO1 / line 20
        Employee priya = emp("EMP-1003", "Priya Sharma", "priya.sharma@example.com", "+91 98765 01003", "React Frontend Developer", now.minusMonths(9).atDay(1), 6000, "React, TypeScript, Tailwind, Next.js", 6);
        assign(priya, react, priya.getHireDate());
        priya.setLastWorkingDay(t.plusDays(12));
        priya.setStatus(EmployeeStatus.RESIGNING);
        priya.setReplacementRequested(true);
        vacancies.save(new VacantPosition(react, react.getMonthlyRate(), priya.getRole(), priya, t.plusDays(13)));

        // --- resigned 2 months ago, no replacement -> BA slot released
        Employee michael = emp("EMP-1006", "Michael Brown", "michael.brown@example.com", "+1 (555) 010-6006", "Business Analyst", po2.getStartDate(), 5200, "Requirements, BPMN, Jira, SQL", 10);
        PoAssignment mb = assign(michael, ba, po2.getStartDate());
        LocalDate mbLwd = now.minusMonths(2).atDay(20);
        michael.setLastWorkingDay(mbLwd);
        michael.setStatus(EmployeeStatus.RESIGNED);
        michael.setReplacementRequested(false);
        mb.close(mbLwd, "RESIGNED");

        // --- last month: Olivia resigned mid-month, Lucas back-filled the same line mid-month (handover)
        Employee olivia = emp("EMP-1009", "Olivia Wilson", "olivia.wilson@example.com", "+61 2 5550 1009", "React Frontend Developer", po1.getStartDate(), 5900, "React, Redux, Jest", 5);
        PoAssignment ow = assign(olivia, react, po1.getStartDate());
        LocalDate owLwd = prev.atDay(10);
        olivia.setLastWorkingDay(owLwd);
        olivia.setStatus(EmployeeStatus.RESIGNED);
        olivia.setReplacementRequested(true);
        ow.close(owLwd, "RESIGNED");
        VacantPosition backfill = vacancies.save(new VacantPosition(react, react.getMonthlyRate(), olivia.getRole(), olivia, owLwd.plusDays(1)));
        Employee lucas = emp("EMP-1010", "Lucas Martin", "lucas.martin@example.com", "+33 1 55 50 1010", "React Frontend Developer", prev.atDay(14), 5800, "React, TypeScript, GraphQL", 4);
        assign(lucas, react, lucas.getHireDate());
        backfill.fill(lucas, lucas.getHireDate());

        log.info("Demo data seeded: 3 projects, 3 POs, {} employees", employees.count());
    }

    private PurchaseOrder po(String number, Project p, LocalDate start, LocalDate end) {
        return new PurchaseOrder(number, p, start, end, "USD");
    }

    private PoLineItem line(PurchaseOrder po, String no, String desc, int rate, int headcount) {
        long months = java.time.temporal.ChronoUnit.MONTHS.between(YearMonth.from(po.getStartDate()), YearMonth.from(po.getEndDate())) + 1;
        PoLineItem li = new PoLineItem(no, desc, BigDecimal.valueOf(rate), BigDecimal.valueOf(headcount), BigDecimal.valueOf((long) rate * headcount * months));
        po.addLineItem(li);
        return li;
    }

    private Employee emp(String id, String name, String email, String phone, String role, LocalDate hire, int salary,
                         String skills, int years) {
        Employee e = new Employee(id);
        e.setFullName(name);
        e.setEmail(email);
        e.setEmailNormalized(Normalizer.email(email));
        e.setPhone(phone);
        e.setPhoneNormalized(Normalizer.phone(phone));
        e.setRole(role);
        e.setHireDate(hire);
        e.setMonthlySalary(BigDecimal.valueOf(salary));
        e.setSkills(skills);
        e.setExperienceYears(years);
        e.setStatus(EmployeeStatus.HIRED);
        return employees.save(e);
    }

    private PoAssignment assign(Employee e, PoLineItem li, LocalDate start) {
        return assignments.save(new PoAssignment(e, li, start, li.getMonthlyRate()));
    }
}
