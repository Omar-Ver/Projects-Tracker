package com.poms.service;

import java.time.LocalDate;
import java.time.YearMonth;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Years of work experience from a CV: adds up the date ranges of the jobs listed ("Jan 2020 - Present", "03/2018 -
 * 06/2021", "2016 - 2019"...), merging ones that overlap. Left out: internships, training, volunteering, student work,
 * and anything under Education, Courses, Projects or similar headings. When the CV has no dated jobs, a sentence like
 * "7+ years of experience" is used instead.
 */
final class ExperienceCalculator {
    private ExperienceCalculator() {}

    /** years: rounded to the nearest whole year. note: how it was worked out, to show before applying it. */
    record Result(Integer years, int months, String note) {}

    private static final String MON = "(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\\.?";
    private static final String YEAR = "(?:19|20)\\d{2}";
    private static final String MM = "(?<!\\d)(?:0?[1-9]|1[0-2])";
    private static final String DATE = "(?:" + MON + "\\s*,?\\s*'?" + YEAR + "|" + MM + "\\s*[/.\\-]\\s*" + YEAR + "|" + YEAR + "\\s*[/.\\-]\\s*(?:0?[1-9]|1[0-2])(?!\\d)|" + YEAR + ")";
    private static final String NOW = "(?:present|current(?:ly)?|now|today|to\\s+date|till\\s+(?:now|date)|ongoing|until\\s+now|الآن|حتى\\s*الآن)";
    private static final Pattern RANGE = Pattern.compile("(" + DATE + ")\\s*(?:-|–|—|~|to|till|until|through|إلى|الى)\\s*(" + DATE + "|" + NOW + ")",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern STATED = Pattern.compile("(\\d{1,2})\\s*\\+?\\s*(?:years|yrs|year)", Pattern.CASE_INSENSITIVE);
    private static final Pattern NOT_A_JOB = Pattern.compile("\\b(?:intern(?:ship)?s?|trainee|training|summer|student|volunteer(?:ing)?|apprentice(?:ship)?|co-?op|graduation\\s+project)\\b|تدريب|متدرب|تطوع",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern STUDY = Pattern.compile("\\b(?:university|faculty|college|school|bachelor|b\\.?\\s?sc|m\\.?\\s?sc|master'?s?|degree|diploma|gpa|graduated|graduation|academy|institute)\\b|جامعة|كلية",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern WORK_HEADING = Pattern.compile("^\\W*(?:(?:professional|work|working|employment|career)\\s+)?(?:experience|experiences|employment(?:\\s+history)?|work\\s+history|career(?:\\s+history)?|professional\\s+background)\\W*$",
            Pattern.CASE_INSENSITIVE);
    private static final Pattern OTHER_HEADING = Pattern.compile("^\\W*(?:education|academic.*|qualifications?|certifications?|certificates?|courses?|trainings?|internships?|projects?|personal\\s+projects|volunteer(?:ing)?.*|activities|extra.?curricular.*|awards?|languages?|skills?|technical\\s+skills|references?|interests|hobbies)\\W*$",
            Pattern.CASE_INSENSITIVE);

    enum Section { NONE, WORK, OTHER }

    record Span(YearMonth from, YearMonth to, String label) {}

    static Result calculate(String text, LocalDate today) {
        List<String> lines = text.replace("\r", "").lines().map(String::trim).toList();
        YearMonth now = YearMonth.from(today);
        List<Span> jobs = new ArrayList<>();
        List<String> leftOut = new ArrayList<>();
        Section section = Section.NONE;
        for (int i = 0; i < lines.size(); i++) {
            String line = lines.get(i);
            if (line.length() <= 40 && !RANGE.matcher(line).find()) {
                if (WORK_HEADING.matcher(line).matches()) { section = Section.WORK; continue; }
                if (OTHER_HEADING.matcher(line).matches()) { section = Section.OTHER; continue; }
            }
            Matcher m = RANGE.matcher(line);
            while (m.find()) {
                YearMonth from = parse(m.group(1), false);
                YearMonth to = m.group(2).matches("(?iu)" + NOW) ? now : parse(m.group(2), true);
                // years alone ("2016 - 2019") read as about three years, not four; "2019 - 2019" as half a year
                boolean yearsOnly = m.group(1).trim().matches("\\d{4}") && m.group(2).trim().matches("\\d{4}");
                if (yearsOnly && from != null && to != null) to = to.getYear() > from.getYear() ? YearMonth.of(to.getYear() - 1, 12) : YearMonth.of(from.getYear(), 6);
                else if (to != null && m.group(2).trim().matches("\\d{4}") && !m.group(1).trim().matches("\\d{4}")) to = YearMonth.of(to.getYear(), 6);
                if (from == null || to == null || to.isBefore(from) || from.isAfter(now)) continue;
                if (to.isAfter(now)) to = now;
                String label = show(from) + " – " + (to.equals(now) && m.group(2).matches("(?iu)" + NOW) ? "now" : show(to));
                // the job title is on the same line as its dates, or on the line just above when the dates stand alone
                String words = RANGE.matcher(line).replaceAll(" ").replaceAll("[^\\p{L}]+", "");
                String around = words.length() < 4 && i > 0 ? lines.get(i - 1) + " " + line : line;
                Matcher nj = NOT_A_JOB.matcher(around);
                if (section == Section.OTHER) leftOut.add(label + " (not under work experience)");
                else if (nj.find()) leftOut.add(label + " (" + nj.group().toLowerCase(Locale.ROOT) + ")");
                else if (section == Section.NONE && STUDY.matcher(around).find()) leftOut.add(label + " (studies)");
                else jobs.add(new Span(from, to, label));
            }
        }
        if (jobs.isEmpty()) {
            Matcher s = STATED.matcher(text);
            int best = -1;
            while (s.find()) { int v = Integer.parseInt(s.group(1)); if (v <= 50) best = Math.max(best, v); }
            if (best < 0) return new Result(null, 0, leftOut.isEmpty() ? null : "No dated jobs found; left out: " + String.join(", ", leftOut) + ".");
            return new Result(best, best * 12, "The CV has no dated jobs to add up; it says " + best + " years." + (leftOut.isEmpty() ? "" : " Left out: " + String.join(", ", leftOut) + "."));
        }
        // merge jobs that overlap (or follow on) so no month is counted twice
        jobs.sort(Comparator.comparing(Span::from));
        int months = 0;
        YearMonth start = null, end = null;
        for (Span j : jobs) {
            if (start == null) { start = j.from(); end = j.to(); continue; }
            if (!j.from().isAfter(end.plusMonths(1))) { if (j.to().isAfter(end)) end = j.to(); }
            else { months += span(start, end); start = j.from(); end = j.to(); }
        }
        months += span(start, end);
        int years = (months + 6) / 12;
        StringBuilder note = new StringBuilder(duration(months)).append(" of work from ").append(jobs.size()).append(jobs.size() == 1 ? " job" : " jobs")
                .append(" (").append(String.join(", ", jobs.stream().map(Span::label).toList())).append(")");
        if (!leftOut.isEmpty()) note.append("; left out: ").append(String.join(", ", leftOut));
        return new Result(years, months, note.append('.').toString());
    }

    /** Months from the first to the last month, both counted (Jan – Mar = 3). */
    private static int span(YearMonth a, YearMonth b) { return (b.getYear() - a.getYear()) * 12 + b.getMonthValue() - a.getMonthValue() + 1; }

    private static YearMonth parse(String raw, boolean end) {
        String t = raw.trim().toLowerCase(Locale.ROOT).replace("'", "");
        Matcher y = Pattern.compile("(19|20)\\d{2}").matcher(t);
        if (!y.find()) return null;
        int year = Integer.parseInt(y.group());
        String rest = (t.substring(0, y.start()) + " " + t.substring(y.end())).replaceAll("[/.\\-,]", " ").trim();
        int month;
        if (rest.isEmpty()) month = end ? 12 : 1;          // a year alone: from its January to its December
        else if (rest.matches("\\d{1,2}")) month = Integer.parseInt(rest);
        else {
            String[] names = {"jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"};
            month = 0;
            for (int k = 0; k < 12; k++) if (rest.startsWith(names[k])) { month = k + 1; break; }
        }
        if (month < 1 || month > 12) return null;
        return YearMonth.of(year, month);
    }

    private static String show(YearMonth m) {
        return m.getMonth().getDisplayName(java.time.format.TextStyle.SHORT, Locale.ENGLISH) + " " + m.getYear();
    }

    static String duration(int months) {
        int y = months / 12, mo = months % 12;
        String ys = y == 0 ? "" : y + (y == 1 ? " year" : " years");
        String ms = mo == 0 ? "" : mo + (mo == 1 ? " month" : " months");
        return ys.isEmpty() ? (ms.isEmpty() ? "0 months" : ms) : ms.isEmpty() ? ys : ys + " " + ms;
    }
}
