package db.migration;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class SeniorityOutOfTitlesTest {
    private static String[] s(String t) { return V42__Seniority_out_of_titles.split(t); }

    @Test
    void theLevelWordMovesOutOfTheTitle() {
        assertThat(s("Junior Backend Developer")).containsExactly("Backend Developer", "Junior");
        assertThat(s("Senior Software Engineer - .Net")).containsExactly("Software Engineer - .Net", "Senior");
        assertThat(s("AI and Automation Sr Specialist")).containsExactly("AI and Automation Specialist", "Senior");
        assertThat(s("CRM Software Tech Senior Specialist")).containsExactly("CRM Software Tech Specialist", "Senior");
        assertThat(s("Jr. iOS Developer")).containsExactly("iOS Developer", "Junior");
        assertThat(s("Junior Backend Developer | System Analyst")).containsExactly("Backend Developer | System Analyst", "Junior");
        assertThat(s("junior RAID support")).containsExactly("RAID support", "Junior");
    }

    @Test
    void titlesWithoutOneClearLevelStayAsTheyAre() {
        assertThat(s("Backend Developer")).isNull();
        assertThat(s("Senior")).isNull();                       // nothing left of the title
        assertThat(s("Junior to Senior Developer")).isNull();   // two levels: unclear
        assertThat(s("Seniority Analyst")).isNull();            // part of another word
        assertThat(s("Srinivas Engineer")).isNull();
    }
}
