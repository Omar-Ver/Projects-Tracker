package com.poms.domain;

import jakarta.persistence.*;

@Entity
@Table(name = "system_settings")
public class SystemSetting {
    @Id @Column(name = "setting_key")
    private String key;
    @Column(name = "setting_value", length = 500000)
    private String value;

    protected SystemSetting() {}
    public SystemSetting(String key, String value) { this.key = key; this.value = value; }
    public String getKey() { return key; }
    public String getValue() { return value; }
    public void setValue(String value) { this.value = value; }
}
