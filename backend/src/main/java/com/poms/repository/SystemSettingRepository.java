package com.poms.repository;

import com.poms.domain.SystemSetting;
import org.springframework.data.jpa.repository.JpaRepository;

public interface SystemSettingRepository extends JpaRepository<SystemSetting, String> {
    /** The festive designs' switches and dates, in one read. */
    @org.springframework.data.jpa.repository.Query("select s from SystemSetting s where s.key like 'season.%'")
    java.util.List<SystemSetting> findFestive();
}
