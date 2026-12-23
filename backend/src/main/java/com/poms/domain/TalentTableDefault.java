package com.poms.domain;

import jakarta.persistence.*;

/** The saved candidate table a user starts with. */
@Entity
@Table(name = "talent_table_defaults")
public class TalentTableDefault {
    @Id @Column(name = "user_id")
    private Long userId;
    @Column(name = "table_id", nullable = false)
    private Long tableId;

    protected TalentTableDefault() {}
    public TalentTableDefault(Long userId, Long tableId) { this.userId = userId; this.tableId = tableId; }
    public Long getTableId() { return tableId; }
}
