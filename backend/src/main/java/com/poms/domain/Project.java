package com.poms.domain;

import jakarta.persistence.*;
import java.time.Instant;

@Entity
@Table(name = "projects")
public class Project {
    @Id @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;
    @Column(nullable = false, unique = true, length = 150)
    private String name;
    private String clientName;   // kept in step with client.name; the free text it was before clients existed
    @ManyToOne
    @JoinColumn(name = "client_id")
    private Client client;
    @Column(length = 1000)
    private String description;
    @Column(nullable = false)
    private Instant createdAt = Instant.now();
    // the project's SPOC, also when it has no PO yet (new POs start with it)
    @Column(length = 150)
    private String spocName;
    @Column(length = 200)
    private String spocEmail;

    public String getSpocName() { return spocName; }
    public void setSpocName(String spocName) { this.spocName = spocName; }
    public String getSpocEmail() { return spocEmail; }
    public void setSpocEmail(String spocEmail) { this.spocEmail = spocEmail; }

    protected Project() {}
    public Project(String name, String clientName, String description) {
        this.name = name; this.clientName = clientName; this.description = description;
    }

    public Long getId() { return id; }
    public String getName() { return name; }
    public void setName(String name) { this.name = name; }
    /** The client's name: from the client record, else the old free-text name. */
    public String getClientName() { return client != null ? client.getName() : clientName; }
    public void setClientName(String clientName) { this.clientName = clientName; }
    public Client getClient() { return client; }
    public void setClient(Client client) { this.client = client; this.clientName = client == null ? null : client.getName(); }
    public String getDescription() { return description; }
    public void setDescription(String description) { this.description = description; }
    public Instant getCreatedAt() { return createdAt; }
}
