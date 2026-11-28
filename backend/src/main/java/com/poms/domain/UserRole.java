package com.poms.domain;

/**
 * ADMIN   - everything, including settings, users, deletes and the date simulator.
 * MANAGER - day-to-day work: onboarding, resignations, POs, invoices (deletes only if allowed in Settings).
 * VIEWER  - read-only access, can export invoices.
 */
public enum UserRole { ADMIN, MANAGER, VIEWER }
