package com.poms.service;

import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class NormalizerTest {

    @Test
    void emailIsTrimmedAndLowercased() {
        assertThat(Normalizer.email("  John.Doe@Mail.COM ")).isEqualTo("john.doe@mail.com");
    }

    @Test
    void phoneFormatsCollapseToSameValue() {
        assertThat(Normalizer.phone("+1 (555) 010-2030")).isEqualTo("+15550102030");
        assertThat(Normalizer.phone("+1-555-010-2030")).isEqualTo("+15550102030");
        assertThat(Normalizer.phone("001 555 010 2030")).isEqualTo("+15550102030");
        assertThat(Normalizer.phone("555.010.2030")).isEqualTo("5550102030");
    }
}
