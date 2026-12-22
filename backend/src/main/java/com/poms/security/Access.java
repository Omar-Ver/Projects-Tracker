package com.poms.security;

import com.poms.domain.Permission;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

/**
 * "May the signed-in user see this?" for field-level rules (salaries, contact details). Administrators see
 * everything; background work with no signed-in user (the daily job, imports at startup) is not restricted.
 */
public final class Access {
    private Access() {}

    public static boolean can(Permission p) {
        Authentication a = SecurityContextHolder.getContext().getAuthentication();
        if (a == null || !a.isAuthenticated()) return true;
        for (GrantedAuthority g : a.getAuthorities()) {
            String s = g.getAuthority();
            if (s.equals(p.authority()) || s.equals(Permission.ADMIN.authority())) return true;
        }
        return false;
    }

    /**
     * Whether the signed-in user gets a notification: it is ticked for them and they can open a section it is about.
     * Administrators get every notification.
     */
    public static boolean notified(Permission p) {
        if (!can(p)) return false;
        for (Permission section : p.visibleWith()) if (can(section)) return true;
        return false;
    }

    public static boolean seesSalary() { return can(Permission.SEE_SALARY); }
    public static boolean seesBudget() { return can(Permission.SEE_POSITION_BUDGET); }
    /** A margin is the unit price minus a cost, so it gives the price away: it needs both. */
    public static boolean seesMargins() { return can(Permission.SEE_MARGINS) && seesUnitPrice(); }
    public static boolean seesUnitPrice() { return can(Permission.SEE_UNIT_PRICE); }
    public static boolean seesIncreases() { return can(Permission.SEE_SALARY_INCREASES); }
    public static boolean seesContacts() { return can(Permission.SEE_CONTACTS); }
}
