package com.poms.web.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

import java.time.Instant;
import java.util.List;

/** Clients: each one owns projects, and through them POs, SPOCs, positions and staff. */
public final class ClientDtos {
    private ClientDtos() {}

    public record ClientRequest(
            @NotBlank(message = "Client name is required") @Size(max = 150)
            @Pattern(regexp = "^[^,]*$", message = "A client name can't contain a comma") String name,
            @Size(max = 8) String code,
            @Size(max = 20) @Pattern(regexp = "^$|^#[0-9a-fA-F]{6}$", message = "Pick one of the colours") String color,
            @Size(max = 3) String defaultCurrency,
            @Size(max = 1000) String notes) {}

    /** spocNames: the client SPOCs named on its projects or POs. logoUrl: its picture (null: none). */
    public record ClientDto(Long id, String name, String code, String color, String defaultCurrency, String notes, Instant createdAt,
                            int projectCount, int poCount, int activePoCount, List<String> projectNames, List<String> spocNames, String logoUrl, boolean restricted) {}

    /** Someone who can be chosen to see a client (administrators see every client, so they aren't listed). */
    public record ClientAccessUser(Long id, String fullName, String title, String roleLabel, boolean enabled, /* null: hand-picked permissions */ Long roleId) {}
    public record ClientAccessRole(Long id, String name, long users) {}
    public record ClientAccessChoices(List<ClientAccessUser> users, List<ClientAccessRole> roles) {}

    /** Who may see a client: everyone (restricted = false), or only these users, whoever has one of these roles, and administrators. roleIds null = keep the roles. */
    public record ClientAccess(@jakarta.validation.constraints.NotNull Boolean restricted, List<Long> userIds, List<Long> roleIds) {}
}
