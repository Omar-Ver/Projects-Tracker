package com.poms.domain;

/** ON_HOLD: still a position on its line (the slot stays reserved) but recruiting is paused; it can't be filled until resumed. */
public enum VacancyStatus {
    OPEN, ON_HOLD, FILLED, CANCELLED;

    /** Still a position to fill (open or on hold), as opposed to filled or cancelled. */
    public boolean isLive() { return this == OPEN || this == ON_HOLD; }
}
