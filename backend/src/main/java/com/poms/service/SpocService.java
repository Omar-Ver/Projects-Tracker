package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.PurchaseOrder;
import com.poms.domain.SpocProfile;
import com.poms.repository.PurchaseOrderRepository;
import com.poms.repository.SpocProfileRepository;
import com.poms.web.dto.SpocDtos.SpocProfileDto;
import com.poms.web.dto.SpocDtos.SpocProfileRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

/**
 * Project SPOC profiles. A PO names its SPOC (purchase_orders.spoc_name); the profile with that name holds the
 * person's details. Renaming a profile renames the SPOC on its POs, and its email is copied to them.
 */
@Service
public class SpocService {

    private final SpocProfileRepository profiles;
    private final PurchaseOrderRepository orders;
    private final AuditService audit;
    private final com.poms.repository.ProjectRepository projects;

    public SpocService(SpocProfileRepository profiles, PurchaseOrderRepository orders, AuditService audit,
                       com.poms.repository.ProjectRepository projects) {
        this.profiles = profiles; this.orders = orders; this.audit = audit; this.projects = projects;
    }

    @Transactional(readOnly = true)
    public List<SpocProfileDto> list() {
        Map<String, Long> counts = orders.findAll().stream().filter(p -> p.getSpocName() != null)
                .collect(Collectors.groupingBy(p -> key(p.getSpocName()), Collectors.counting()));
        Map<String, Long> projectCounts = projects.findAll().stream().filter(p -> p.getSpocName() != null)
                .collect(Collectors.groupingBy(p -> key(p.getSpocName()), Collectors.counting()));
        return profiles.findAll().stream()
                .sorted(Comparator.comparing(SpocProfile::getName, String.CASE_INSENSITIVE_ORDER))
                .map(s -> toDto(s, counts.getOrDefault(key(s.getName()), 0L).intValue(), projectCounts.getOrDefault(key(s.getName()), 0L).intValue()))
                .toList();
    }

    @Transactional(readOnly = true)
    public SpocProfileDto get(Long id) {
        SpocProfile s = find(id);
        return toDto(s, orders.findBySpocNameIgnoreCase(s.getName()).size(), projects.findBySpocNameIgnoreCase(s.getName()).size());
    }

    @Transactional
    public SpocProfileDto create(SpocProfileRequest req) {
        String name = clean(req.name());
        if (profiles.findByNameIgnoreCase(name).isPresent())
            throw ApiException.conflict("SPOC profile already exists.", Map.of("name", name + " already has a profile."));
        SpocProfile s = new SpocProfile(name);
        apply(s, req);
        profiles.save(s);
        int pos = syncPos(name, s, name);
        audit.record("SPOC_PROFILE_CREATED", "SpocProfile", s.getId(), name, pos + " PO(s)");
        return toDto(s, pos, projects.findBySpocNameIgnoreCase(s.getName()).size());
    }

    @Transactional
    public SpocProfileDto update(Long id, SpocProfileRequest req) {
        SpocProfile s = find(id);
        String before = s.getName(), name = clean(req.name());
        if (profiles.existsByNameIgnoreCaseAndIdNot(name, id))
            throw ApiException.conflict("SPOC profile already exists.", Map.of("name", "Another SPOC is already called " + name + "."));
        List<String> changes = new ArrayList<>();
        if (!before.equals(name)) changes.add("renamed from " + before);
        if (!Objects.equals(s.getEmail(), clean(req.email()))) changes.add("email " + Objects.toString(s.getEmail(), "—") + " → " + Objects.toString(clean(req.email()), "—"));
        if (!Objects.equals(s.getPhone(), Phones.entered(s.getPhone(), req.phone()))) changes.add("phone updated");
        if (!Objects.equals(s.getJobTitle(), clean(req.jobTitle()))) changes.add("job title updated");
        if (!Objects.equals(s.getOrganization(), clean(req.organization()))) changes.add("organization updated");
        if (!Objects.equals(s.getNotes(), cleanNotes(req.notes()))) changes.add("notes updated");
        s.setName(name);
        apply(s, req);
        s.touch();
        int pos = syncPos(before, s, name);
        audit.record("SPOC_PROFILE_UPDATED", "SpocProfile", id, name, changes.isEmpty() ? "no changes" : String.join("; ", changes));
        return toDto(s, pos, projects.findBySpocNameIgnoreCase(s.getName()).size());
    }

    /** Removes the profile only; its POs keep the SPOC name. */
    @Transactional
    public void delete(Long id) {
        SpocProfile s = find(id);
        profiles.delete(s);
        audit.record("SPOC_PROFILE_DELETED", "SpocProfile", id, s.getName(), "POs keep the SPOC name");
    }

    /** POs named {@code oldName}: give them the profile's (new) name and, when it has one, its email. */
    private int syncPos(String oldName, SpocProfile s, String newName) {
        List<PurchaseOrder> list = orders.findBySpocNameIgnoreCase(oldName);
        for (PurchaseOrder po : list) {
            String was = po.getSpocName();
            po.setSpocName(newName);
            if (s.getEmail() != null) po.setSpocEmail(s.getEmail());
            if (!was.equalsIgnoreCase(newName))
                audit.record("PO_UPDATED", "PurchaseOrder", po.getId(), po.getPoNumber(), "SPOC " + was + " → " + newName);
        }
        // projects with this SPOC follow too
        for (com.poms.domain.Project p : projects.findBySpocNameIgnoreCase(oldName)) {
            p.setSpocName(newName);
            if (s.getEmail() != null) p.setSpocEmail(s.getEmail());
        }
        return list.size();
    }

    private void apply(SpocProfile s, SpocProfileRequest req) {
        s.setEmail(clean(req.email()));
        s.setPhone(Phones.entered(s.getPhone(), req.phone()));
        s.setJobTitle(clean(req.jobTitle()));
        s.setOrganization(clean(req.organization()));
        s.setNotes(cleanNotes(req.notes()));
    }

    private SpocProfile find(Long id) {
        return profiles.findById(id).orElseThrow(() -> ApiException.notFound("SPOC profile " + id + " not found."));
    }

    private static SpocProfileDto toDto(SpocProfile s, int poCount, int projectCount) {
        return new SpocProfileDto(s.getId(), s.getName(), s.getEmail(), s.getPhone(), s.getJobTitle(), s.getOrganization(),
                s.getNotes(), s.getCreatedAt(), s.getUpdatedAt(), poCount, projectCount);
    }

    private static String key(String name) { return name.trim().toLowerCase(Locale.ROOT); }
    /** Trimmed, inner spaces collapsed (same as SPOC names on POs), blank = null. */
    static String clean(String s) { return s == null || s.isBlank() ? null : s.trim().replaceAll("\\s+", " "); }
    private static String cleanNotes(String s) { return s == null || s.isBlank() ? null : s.strip(); }
}
