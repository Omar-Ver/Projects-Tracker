package com.poms.service;

import com.poms.common.ApiException;
import org.junit.jupiter.api.Test;

import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class PhonesTest {

    @Test
    void everyWayOfWritingAnEgyptianMobileIsTheSame() {
        for (String s : List.of("01012345678", "1012345678", "+20 101 234 5678", "+20 0101 234 5678", "0020 1012345678", "201012345678", "+20)01012345678", "(+20) 10-1234-5678")) {
            assertThat(Phones.canonical(s)).as(s).isEqualTo("+20 1012345678");
            assertThat(Normalizer.phone(s)).as(s).isEqualTo("+201012345678");
        }
    }

    @Test
    void otherCountriesNeedTheirCode() {
        assertThat(Phones.canonical("+966 050 123 4567")).isEqualTo("+966 501234567");
        assertThat(Phones.canonical("00971 50 123 4567")).isEqualTo("+971 501234567");
        assertThat(Phones.canonical("+1 (555) 010-2030")).isEqualTo("+1 5550102030");
        assertThat(Phones.canonical("+39 06 1234 5678")).isEqualTo("+39 0612345678");   // Italy keeps its 0
        for (String s : List.of("0501234567", "202612-009", "+999 1234567", "+20 12", "01012345678 / 01112345678", "abc"))
            assertThat(Phones.canonical(s)).as(s).isNull();
        assertThatThrownBy(() -> Phones.entered(null, "0501234567")).isInstanceOf(ApiException.class);
        // already there: saving the rest of the profile leaves it alone
        assertThat(Phones.entered("01012345678 / 01112345678", "01012345678 / 01112345678")).isEqualTo("01012345678 / 01112345678");
        assertThat(Phones.entered("+20 1012345678", " ")).isNull();
    }

    @Test
    void searchingWorksWithAndWithoutTheCode() {
        for (String s : List.of("0101", "01012345678", "+20101", "2010123", "345678", "010", "0020101")) assertThat(Phones.finds("+20 1012345678", s)).as(s).isTrue();
        for (String s : List.of("01", "000", "001", "0001", "POS-0001", "EMP-0012", "0111", "java")) assertThat(Phones.finds("+20 1012345678", s)).as(s).isFalse();
    }

    @Test
    void aCvsPhoneIsNotItsInvoiceNumber() {
        assertThat(ResumeParserService.findPhone("Invoice 202612-009\nTotal 1200.00")).isNull();
        assertThat(ResumeParserService.findPhone("Invoice 202612-009\nMobile: 010 1234 5678")).isEqualTo("+20 1012345678");
        assertThat(ResumeParserService.findPhone("Phone: 555 321 7788")).isEqualTo("555 321 7788");   // the country is asked for
        assertThat(ResumeParserService.findPhone("0501234567 | Riyadh")).isEqualTo("0501234567");
    }
}
