package com.poms.service;

import org.junit.jupiter.api.Test;

import java.time.LocalDate;

import static org.assertj.core.api.Assertions.assertThat;

class ExperienceCalculatorTest {
    static final LocalDate TODAY = LocalDate.of(2026, 12, 17);

    @Test
    void addsUpJobsAndLeavesOutInternshipsAndStudies() {
        String cv = """
                Mona Samir
                Senior React Developer
                Summary
                Over 10 years of passion for the web.
                Professional Experience
                Lead Front-end Engineer, Fintech Co.
                Jan 2022 - Present
                Front-end Developer, Shop Ltd. | 03/2019 – 12/2021
                Software Engineering Intern, Big Corp
                Jun 2018 - Aug 2018
                Freelance web developer (part time) 2020 - 2021
                Education
                B.Sc. Computer Science, Cairo University
                2014 - 2018
                Courses
                React advanced training, Sep 2019 - Oct 2019
                """;
        ExperienceCalculator.Result r = ExperienceCalculator.calculate(cv, TODAY);
        // Mar 2019 – Dec 2026 without gaps (the freelance years overlap the Shop job): 7 years 10 months
        assertThat(r.months()).isEqualTo(94);
        assertThat(r.years()).isEqualTo(8);
        assertThat(r.note()).contains("7 years 10 months").contains("Jun 2018 – Aug 2018 (intern)").contains("Jan 2014")
                .contains("not under work experience");
    }

    @Test
    void yearsAloneAndGaps() {
        String cv = "Experience\nAccountant, ABC 2012 - 2015\nSenior Accountant, XYZ Feb 2017 to Jan 2019\n";
        ExperienceCalculator.Result r = ExperienceCalculator.calculate(cv, TODAY);
        assertThat(r.months()).isEqualTo(36 + 24);   // 2012–2014 and Feb 2017 – Jan 2019; the gap isn't counted
        assertThat(r.years()).isEqualTo(5);
    }

    @Test
    void fallsBackToWhatTheCvSays() {
        ExperienceCalculator.Result r = ExperienceCalculator.calculate("Java developer with 6+ years of experience", TODAY);
        assertThat(r.years()).isEqualTo(6);
        assertThat(r.note()).contains("says 6 years");
    }
}
