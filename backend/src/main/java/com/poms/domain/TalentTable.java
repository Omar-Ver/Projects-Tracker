package com.poms.domain;

import jakarta.persistence.*;

import java.util.HashSet;
import java.util.Set;

/** A saved set-up of the Talent Pool's candidate table (JSON, written and read by the screen). Only its owner changes it. */
@Entity
@Table(name = "talent_tables")
public class TalentTable {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(name = "owner_id", nullable = false)
    private Long ownerId;
    @Column(nullable = false, length = 80)
    private String name;
    @Column(nullable = false, length = 8000)
    private String setup;
    /** Shared with everyone who sees the Talent Pool. */
    @Column(nullable = false)
    private boolean everyone;
    /** Shared with these users (their ids). */
    @ElementCollection(fetch = FetchType.EAGER)
    @CollectionTable(name = "talent_table_people", joinColumns = @JoinColumn(name = "table_id"))
    @Column(name = "user_id", nullable = false)
    private Set<Long> people = new HashSet<>();

    protected TalentTable() {}
    public TalentTable(Long ownerId) { this.ownerId = ownerId; }

    public Long getId() { return id; }
    public Long getOwnerId() { return ownerId; }
    public String getName() { return name; }
    public void setName(String v) { this.name = v; }
    public String getSetup() { return setup; }
    public void setSetup(String v) { this.setup = v; }
    public boolean isEveryone() { return everyone; }
    public Set<Long> getPeople() { return people; }
    /** Everyone, or only these people; neither = private. */
    public void share(boolean everyone, Set<Long> with) {
        this.everyone = everyone;
        people.clear();
        if (!everyone) people.addAll(with);
    }
}
