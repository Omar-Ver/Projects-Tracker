package com.poms.service;

import com.poms.common.ApiException;
import com.poms.web.dto.EmployeeDtos.UniquenessResult;
import com.poms.web.dto.SystemDtos.ParsedResume;
import org.apache.pdfbox.Loader;
import org.apache.pdfbox.pdmodel.PDDocument;
import org.apache.pdfbox.text.PDFTextStripper;
import org.apache.poi.xwpf.extractor.XWPFWordExtractor;
import org.apache.poi.xwpf.usermodel.XWPFDocument;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Extracts candidate details from a PDF / DOCX / TXT resume with lightweight heuristics
 * (no external AI service, so resumes never leave the server). The UI pre-fills the onboarding
 * form for human review, and the extracted email/phone are immediately checked for duplicates.
 */
@Service
public class ResumeParserService {

    private static final Pattern EMAIL = Pattern.compile("[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}");
    private static final Pattern PHONE = Pattern.compile("(?<![\\w])(\\+?\\(?\\d[\\d \\t().-]{6,18}\\d)(?![\\w])");
    private static final Pattern LABELLED_NAME = Pattern.compile("^\\s*(?:full\\s*)?name\\s*[:\\-]\\s*(.+)$", Pattern.CASE_INSENSITIVE | Pattern.MULTILINE);
    private static final Pattern LABELLED_ROLE = Pattern.compile("^\\s*(?:title|role|position|designation|current\\s+role|job\\s+title)\\s*[:\\-]\\s*(.+)$", Pattern.CASE_INSENSITIVE | Pattern.MULTILINE);
    private static final Pattern SKILLS_LINE = Pattern.compile("^\\s*(?:technical\\s+)?skills?\\s*[:\\-]\\s*(.+)$", Pattern.CASE_INSENSITIVE | Pattern.MULTILINE);

    private static final List<String> ROLE_WORDS = List.of("developer", "engineer", "manager", "analyst", "consultant",
            "architect", "designer", "tester", "qa", "lead", "specialist", "administrator", "scientist", "devops",
            "programmer", "director", "officer", "coordinator", "accountant", "intern");

    private static final List<String> KNOWN_SKILLS = List.of("Java", "Spring Boot", "Spring", "Hibernate", "Kotlin", "Python",
            "Django", "Flask", "JavaScript", "TypeScript", "React", "Angular", "Vue", "Node.js", "Next.js", "HTML", "CSS",
            "Tailwind", "SQL", "PostgreSQL", "MySQL", "Oracle", "MongoDB", "Redis", "Kafka", "RabbitMQ", "AWS", "Azure",
            "GCP", "Docker", "Kubernetes", "Terraform", "Jenkins", "Git", "CI/CD", "Linux", "Microservices", "REST",
            "GraphQL", "C#", ".NET", "C++", "Go", "Rust", "PHP", "Laravel", "Selenium", "Cypress", "JUnit", "Playwright",
            "SAP", "SAP S/4HANA", "ABAP", "Salesforce", "Power BI", "Tableau", "Excel", "Spark", "Hadoop", "Airflow",
            "Snowflake", "Databricks", "Machine Learning", "TensorFlow", "PyTorch", "Agile", "Scrum", "Jira", "Figma");

    private final EmployeeService employeeService;
    private final ClockService clock;

    public ResumeParserService(EmployeeService employeeService, ClockService clock) { this.employeeService = employeeService; this.clock = clock; }

    public ParsedResume parse(MultipartFile file) {
        if (file == null || file.isEmpty()) throw ApiException.rule("Please upload a resume file.");
        String name = Optional.ofNullable(file.getOriginalFilename()).orElse("resume");
        byte[] bytes;
        try { bytes = file.getBytes(); } catch (IOException e) { throw ApiException.rule("Could not read the resume file: " + e.getMessage()); }
        return parse(name, bytes, null);
    }

    /** The LinkedIn profile a CV points to; null when there is none or the file can't be read. */
    static String linkedin(String fileName, byte[] bytes) {
        String text = null;
        try { text = extractText(bytes, fileName.toLowerCase(Locale.ROOT)); } catch (ApiException e) { return null; }
        return LinkedIn.inFile(fileName, bytes, text);
    }

    /** A file already on someone's profile (their caliber CV): duplicates are checked against everyone else. */
    public ParsedResume parse(String fileName, byte[] bytes, Long employeeId) {
        String name = Optional.ofNullable(fileName).orElse("resume");
        String text = extractText(bytes, name.toLowerCase(Locale.ROOT));
        ParsedResume r = parseText(name, text, employeeId), l = r;
        LinkedInPdf.Profile p = name.toLowerCase(Locale.ROOT).endsWith(".pdf") ? LinkedInPdf.read(bytes, text) : null;
        String li = LinkedIn.inFile(name, bytes, text);
        if (p == null) return new ParsedResume(l.fileName(), l.fullName(), l.email(), l.phone(), l.role(), l.experienceYears(), l.skills(), l.textPreview(), l.conflicts(), l.warnings(), l.experienceNote(), li);
        // LinkedIn's own PDF: its name and headline are where LinkedIn puts them; it rarely has an e-mail or phone
        LinkedHashSet<String> skills = new LinkedHashSet<>(p.skills());
        for (String s : l.skills()) if (skills.stream().noneMatch(s::equalsIgnoreCase)) skills.add(s);
        List<String> warnings = new ArrayList<>();
        if (l.email() == null) warnings.add("No e-mail in the LinkedIn PDF - please enter it manually.");
        if (l.phone() == null) warnings.add("No phone number in the LinkedIn PDF - please enter it manually.");
        return new ParsedResume(l.fileName(), p.name() == null ? l.fullName() : p.name(), l.email(), l.phone(), p.headline() == null ? l.role() : p.headline(), l.experienceYears(),
                skills.stream().limit(25).toList(), l.textPreview(), l.conflicts(), warnings, l.experienceNote(), li);
    }

    ParsedResume parseText(String fileName, String text) { return parseText(fileName, text, null); }

    ParsedResume parseText(String fileName, String text, Long excludeId) {
        List<String> warnings = new ArrayList<>();
        String normalized = text.replace(' ', ' ').replace("\r", "");
        List<String> lines = normalized.lines().map(String::trim).filter(s -> !s.isEmpty()).toList();

        String email = find(EMAIL, normalized);
        String phone = findPhone(normalized);
        String fullName = extractName(normalized, lines, email);
        String role = extractRole(normalized, lines, fullName);
        ExperienceCalculator.Result exp = ExperienceCalculator.calculate(normalized, clock == null ? java.time.LocalDate.now() : clock.today());
        Integer years = exp.years();
        List<String> skills = extractSkills(normalized);

        if (email == null) warnings.add("No email address found - please enter it manually.");
        if (phone == null) warnings.add("No phone number found - please enter it manually.");
        if (fullName == null) warnings.add("Could not detect the candidate name.");
        if (role == null) warnings.add("Could not detect a role / job title.");

        UniquenessResult u = employeeService.checkUnique(null, email, phone, excludeId);
        String preview = normalized.length() > 600 ? normalized.substring(0, 600) + "..." : normalized;
        return new ParsedResume(fileName, fullName, email, phone, role, years, skills, preview, u.conflicts(), warnings, exp.note(), LinkedIn.inText(normalized));
    }

    // ------------------------------------------------------------------ extraction

    private static String extractText(byte[] bytes, String lowerName) {
        try {
            if (lowerName.endsWith(".pdf")) {
                try (PDDocument doc = Loader.loadPDF(bytes)) {
                    return new PDFTextStripper().getText(doc);
                }
            }
            if (lowerName.endsWith(".docx")) {
                try (XWPFDocument doc = new XWPFDocument(new ByteArrayInputStream(bytes));
                     XWPFWordExtractor ex = new XWPFWordExtractor(doc)) {
                    return ex.getText();
                }
            }
            if (lowerName.endsWith(".txt")) return new String(bytes, StandardCharsets.UTF_8);
        } catch (IOException | RuntimeException e) {
            throw ApiException.rule("Could not read the resume file: " + e.getMessage());
        }
        throw new ApiException(HttpStatus.UNSUPPORTED_MEDIA_TYPE, "Only PDF, DOCX or TXT resumes can be read (an old .doc file can't: save it as .docx).", null);
    }

    private static String find(Pattern p, String text) {
        Matcher m = p.matcher(text);
        return m.find() ? m.group().trim() : null;
    }

    private static final Pattern PHONE_LABEL = Pattern.compile("(?iu)(phone|mobile|\\bmob\\b|\\btel|cell|contact|whats\\s?app|call|هاتف|موبايل|جوال|تليفون)[^\\n]{0,20}$");

    /** The first number whose country is known; else one that is called a phone, or is written like a local one. */
    static String findPhone(String text) {
        Matcher m = PHONE.matcher(text);
        String local = null;
        while (m.find()) {
            String candidate = m.group(1).trim();
            int digits = candidate.replaceAll("\\D", "").length();
            // skip date ranges like 2019 - 2023 and other short numbers
            if (digits >= 8 && digits <= 15 && !candidate.matches(".*\\b(19|20)\\d{2}\\s*[-–]\\s*(19|20)\\d{2}.*")) {
                String known = Phones.canonical(candidate);
                if (known != null) return known;
                boolean called = PHONE_LABEL.matcher(text.substring(Math.max(0, m.start() - 40), m.start())).find();
                if (local == null && (called || digits >= 9 && candidate.matches("[(0].*"))) local = candidate;
            }
        }
        return local;
    }

    private static String extractName(String text, List<String> lines, String email) {
        Matcher m = LABELLED_NAME.matcher(text);
        if (m.find()) return clean(m.group(1));
        for (String line : lines.subList(0, Math.min(6, lines.size()))) {
            String l = line.replaceAll("[|•·].*$", "").trim();
            if (l.length() < 3 || l.length() > 60) continue;
            String lower = l.toLowerCase(Locale.ROOT);
            if (lower.contains("resume") || lower.contains("curriculum") || lower.contains("vitae") || lower.contains("@")
                    || lower.matches(".*\\d.*") || ROLE_WORDS.stream().anyMatch(lower::contains)) continue;
            String[] words = l.split("\\s+");
            if (words.length >= 2 && words.length <= 4 && Arrays.stream(words).allMatch(w -> w.matches("[\\p{L}][\\p{L}'.-]*"))) {
                return titleCase(l);
            }
        }
        if (email != null) {
            String local = email.substring(0, email.indexOf('@')).replaceAll("\\d", "");
            String[] parts = local.split("[._-]");
            if (parts.length >= 2) return titleCase(String.join(" ", parts));
        }
        return null;
    }

    private static String extractRole(String text, List<String> lines, String name) {
        Matcher m = LABELLED_ROLE.matcher(text);
        if (m.find()) return clean(m.group(1));
        for (String line : lines.subList(0, Math.min(8, lines.size()))) {
            String lower = line.toLowerCase(Locale.ROOT);
            if (name != null && line.equalsIgnoreCase(name)) continue;
            if (line.length() <= 60 && !lower.contains("@") && ROLE_WORDS.stream().anyMatch(w -> lower.matches(".*\\b" + w + "\\b.*"))) {
                return clean(line.replaceAll("[|•·].*$", ""));
            }
        }
        return null;
    }

    private static List<String> extractSkills(String text) {
        LinkedHashSet<String> out = new LinkedHashSet<>();
        for (String s : KNOWN_SKILLS) {
            Pattern p = Pattern.compile("(?<![\\w])" + Pattern.quote(s) + "(?![\\w])", Pattern.CASE_INSENSITIVE);
            if (p.matcher(text).find()) out.add(s);
        }
        Matcher m = SKILLS_LINE.matcher(text);
        if (m.find()) {
            for (String part : m.group(1).split("[,;|•/]")) {
                String t = part.trim();
                if (t.length() >= 2 && t.length() <= 30) out.add(t);
            }
        }
        // "Spring Boot" implies "Spring"; keep the list tidy
        if (out.contains("Spring Boot")) out.remove("Spring");
        return out.stream().limit(25).toList();
    }

    private static String clean(String s) {
        return s == null ? null : s.replaceAll("\\s+", " ").trim();
    }

    private static String titleCase(String s) {
        StringBuilder b = new StringBuilder();
        for (String w : s.trim().toLowerCase(Locale.ROOT).split("\\s+")) {
            if (w.isEmpty()) continue;
            if (b.length() > 0) b.append(' ');
            b.append(Character.toUpperCase(w.charAt(0))).append(w.substring(1));
        }
        return b.toString();
    }
}
