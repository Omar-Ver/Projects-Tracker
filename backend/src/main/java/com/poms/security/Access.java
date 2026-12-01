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

    public static boolean seesSalaries() { return can(Permission.SEE_SALARIES); }
    public static boolean seesContacts() { return can(Permission.SEE_CONTACTS); }
}
