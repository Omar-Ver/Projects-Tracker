package com.poms.web.dto;

import jakarta.validation.constraints.Email;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

import java.time.Instant;

public final class SpocDtos {
    private SpocDtos() {}

    public record SpocProfileRequest(
            @NotBlank(message = "SPOC name is required") @Size(max = 150) String name,
            @Email(message = "Invalid email") @Size(max = 200) String email,
            @Size(max = 50) String phone,
            @Size(max = 150) String jobTitle,
            @Size(max = 150) String organization,
            @Size(max = 2000) String notes) {}

    public record SpocProfileDto(Long id, String name, String email, String phone, String jobTitle,
                                 String organization, String notes, Instant createdAt, Instant updatedAt,
                                 /* POs that currently have this SPOC */
                                 int poCount,
                                 /* projects that have this SPOC (also ones without a PO yet) */
                                 int projectCount) {}
}
