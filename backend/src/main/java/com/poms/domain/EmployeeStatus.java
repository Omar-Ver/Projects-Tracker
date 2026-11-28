package com.poms.domain;

/** Resignation lifecycle: HIRED -> (LWD set) RESIGNING -> (day after LWD) RESIGNED. */
public enum EmployeeStatus { HIRED, RESIGNING, RESIGNED }
