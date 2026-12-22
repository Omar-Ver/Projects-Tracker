package com.poms.web.dto;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

/** Reactive PO dashboard. Every number is recalculated from the filtered set of line items. */
public final class DashboardDtos {
    private DashboardDtos() {}

    /** poNumber, project and status accept several values separated by commas (any of them matches). month = YYYY-MM for the revenue card. */
    public record DashboardFilter(String q, String poNumber, String project, String lineItem,
                                  String employeeId, String status, String month, String spoc, String client) {
        public boolean isEmpty() {
            return blank(q) && blank(poNumber) && blank(project) && blank(lineItem) && blank(employeeId) && blank(status) && blank(spoc) && blank(client);
        }
        private static boolean blank(String s) { return s == null || s.isBlank(); }
    }

    /** Shared money + headcount metrics used at every level (overall, project, PO, line). */
    public record Metrics(BigDecimal totalValue, BigDecimal utilized, BigDecimal committed, BigDecimal remaining,
                          BigDecimal remainingAfterPlan, double utilizationPct, long activeEmployees, long resigningEmployees, long openVacancies) {}

    public record EmployeeChip(Long id, String employeeId, String fullName, String status, LocalDate lastWorkingDay) {}

    public record VacancyChip(Long id, String role, LocalDate availableFrom, String vacatedByEmployeeId, BigDecimal monthlyRate, boolean onHold) {}

    /** One person's use of a line: billed to date (utilized) and still to come until they leave or the PO ends (forecast). */
    public record LineUser(Long assignmentId, Long employeePk, String employeeId, String fullName, String status, boolean active,
                           LocalDate from, LocalDate to, BigDecimal monthlyRate, BigDecimal utilized, BigDecimal forecast,
                           double shareOfUtilizedPct, LocalDate startDate) {}

    public record LineRow(Long lineItemId, String lineNumber, String description, BigDecimal monthlyRate, BigDecimal headcount,
                          long availableSlots, Metrics metrics, List<EmployeeChip> employees, List<VacancyChip> vacancies,
                          List<LineUser> users, BigDecimal positionBudget) {}

    public record PoRow(Long poId, String poNumber, Long projectId, String projectName, String status, String currency,
                        LocalDate startDate, LocalDate endDate, Metrics metrics, List<LineRow> lineItems, String spocName,
                        int overLimitLines) {}

    /** waitingForPo: people working on it without a PO yet, not in metrics. */
    public record ProjectRow(Long projectId, String projectName, String clientName, int poCount, Metrics metrics, long waitingForPo) {}

    /** openWithoutPo: open positions not on a PO yet, included in metrics.openVacancies (they belong to no PO row). */
    public record Totals(int projectCount, int poCount, int lineItemCount, Metrics metrics, long openWithoutPo, WaitingPeople waiting) {}

    /**
     * People working today without a running PO. active and resigning hold a position without a PO, so metrics does not count
     * them; poEnded are still on a PO that ended, and metrics does. withoutPrice: how many of all of them have no price yet.
     */
    public record WaitingPeople(long active, long resigning, long poEnded, long withoutPrice) {}

    /** Billed amount (pro-rata, like the invoice) for one month on the filtered lines. */
    public record Revenue(int year, int month, BigDecimal amount, String currency, int lines, long employees, long proRated,
                          long rewards, BigDecimal rewardAmount) {}

    public record DashboardResponse(LocalDate systemDate, boolean filtered, Totals totals,
                                    List<ProjectRow> projects, List<PoRow> purchaseOrders, Revenue revenue, Facets facets) {}

    /** One choice in a filter drop-down and how many POs it leaves. */
    public record FacetValue(String value, long pos) {}

    /**
     * What each filter drop-down can still offer: the values found on the lines that match all the <i>other</i> filters,
     * so picking a SPOC narrows the PO numbers, projects and statuses (and the other way round).
     */
    public record Facets(List<FacetValue> poNumbers, List<FacetValue> projects, List<FacetValue> spocs, List<FacetValue> statuses,
                         List<FacetValue> clients) {}

    /** One month of the year so far: what was billed, per currency (amounts are never added across currencies). */
    public record YearMonthRevenue(String month, java.util.Map<String, BigDecimal> amounts) {}

    /**
     * Revenue for the year so far (January to the current month), on the same lines and with the same rules as the
     * month card. pos = the POs on those lines that run during the year; clients = whose they are.
     */
    public record YearRevenue(int year, String throughMonth, java.util.Map<String, BigDecimal> totals, List<YearMonthRevenue> months,
                              int pos, List<String> clients) {}

    /**
     * One month of the revenue card, per currency. planned: a month still to come. salaries is null without "Net revenue & margin";
     * revenue includes the rewards, which are passed on in full, and waiting: the work of people without a running PO at their
     * temporary (or last PO) price, not invoiced until a PO covers it.
     */
    public record MoneyMonth(String month, boolean planned, java.util.Map<String, BigDecimal> revenue, java.util.Map<String, BigDecimal> rewards,
                             java.util.Map<String, BigDecimal> salaries, int lines, long people, long proRated, int withoutSalary,
                             java.util.Map<String, BigDecimal> waiting, long waitingPeople) {}
    /** targets: the monthly target per currency, only for figures of the whole company (null when filtered or partly hidden). */
    public record MoneyYear(int year, LocalDate today, List<MoneyMonth> months, java.util.Map<String, BigDecimal> targets, boolean mayTarget) {}

    /** An open position: how long it has been empty and what it could have billed since. rate and missed need "Unit prices". */
    public record Seat(Long vacancyId, String role, String projectName, String poNumber, String lineNumber, LocalDate since, long days,
                       BigDecimal monthlyRate, String currency, BigDecimal missed) {}
    /**
     * How long a PO's money lasts at what it is billed per month today. lastsUntil is null when nothing is billed now.
     * lineNumber / lineLastsUntil: its first line to run out.
     */
    public record RunOut(Long poId, String poNumber, String projectName, String currency, BigDecimal left, BigDecimal monthlySpend,
                         LocalDate lastsUntil, LocalDate endDate, boolean beforeEnd, Long lineItemId, String lineNumber, LocalDate lineLastsUntil) {}
    /** kind: PO_END, LEAVING, CONTRACT_END or JOINING. */
    public record Upcoming(String key, String kind, LocalDate date, String title, String detail, String link) {}
    /** tone: bad, warn or info. assignedTo / assignedBy are names; snoozedUntil is the signed-in user's own. */
    public record Alert(String key, String kind, String tone, String title, String detail, LocalDate date, String link, Long poId, Long employeePk,
                        Long vacancyId, String assignedTo, boolean assignedToMe, String assignedBy, boolean assignedByMe, String note, LocalDate snoozedUntil) {}
    public record Overview(LocalDate today, List<Seat> seats, List<RunOut> runOuts, List<Upcoming> upcoming, List<Alert> alerts) {}

    /**
     * Net revenue of one month: what each person is billed (the PO unit price, pro-rated like the invoice) minus their
     * current monthly salary pro-rated over the same days. One-time rewards are billed but passed on in full: shown apart, not in the net.
     */
    public record NetRevenue(int year, int month, List<NetTotal> totals, List<NetPerson> people, int withoutSalary, List<PeriodMargin> period) {}

    /**
     * Margin over the whole period of the POs shown, per currency: unit price billed minus salaries over the same days,
     * from each PO's start to today (to date) and from tomorrow to the PO end for people still on it (planned). Rewards
     * are billed and used from the PO but passed on in full, so they add nothing and are left out.
     */
    public record PeriodMargin(String currency, BigDecimal billedToDate, BigDecimal salariesToDate, BigDecimal marginToDate, Double marginPctToDate,
                               BigDecimal billedPlanned, BigDecimal salariesPlanned, BigDecimal projectedMargin, Double projectedPct,
                               int people, int withoutSalary, java.time.LocalDate from, java.time.LocalDate to) {}

    /** Totals for one currency. marginPct = net / billed. */
    public record NetTotal(String currency, BigDecimal billed, BigDecimal salaries, BigDecimal net, Double marginPct,
                           BigDecimal rewards, int people) {}

    /** One person in the month: days billed of the month's days, unit price, salary, both pro-rated, and the difference. noPo: null, WAITING (no PO yet) or PO_ENDED when some of it is on no running PO. */
    public record NetPerson(String employeeId, String name, String project, String poNumbers, String currency, int days, int totalDays,
                            BigDecimal unitPrice, BigDecimal billed, BigDecimal salary, BigDecimal salaryCost, BigDecimal net,
                            Double marginPct, BigDecimal rewards, String noPo) {}
}
