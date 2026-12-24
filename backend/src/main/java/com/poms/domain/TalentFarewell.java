package com.poms.domain;

import jakarta.persistence.*;

import java.io.Serializable;

/** A user has seen someone's globe vanish from the Talent Pool on their joining day: it isn't shown to them again. */
@Entity
@Table(name = "talent_farewells_seen")
@IdClass(TalentFarewell.Key.class)
public class TalentFarewell {
    public record Key(Long userId, Long applicationId) implements Serializable {}

    @Id @Column(name = "user_id")
    private Long userId;
    @Id @Column(name = "application_id")
    private Long applicationId;

    protected TalentFarewell() {}
    public TalentFarewell(Long userId, Long applicationId) { this.userId = userId; this.applicationId = applicationId; }

    public Long getApplicationId() { return applicationId; }
}
