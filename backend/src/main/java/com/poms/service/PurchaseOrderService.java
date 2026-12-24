package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.*;
import com.poms.repository.*;
import com.poms.web.dto.PoDtos.*;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.temporal.ChronoUnit;
import java.util.*;
import java.util.stream.Collectors;

@Service
public class PurchaseOrderService {

    @org.springframework.beans.factory.annotation.Autowired private com.poms.security.ClientVisibility visibility;

    private final ProjectRepository projects;
    private final PurchaseOrderRepository orders;
    private final PoLineItemRepository lineItems;
    private final PoAssignmentRepository assignments;
    private final VacantPositionRepository vacancies;
    private final InvoiceRepository invoices;
    private final SettingsService settings;
    private final AuditService audit;
    private final EmployeeRewardRepository rewards;
    private final SpocProfileRepository spocProfiles;
    private final ClockService clock;
    private final com.poms.repository.CostSplitRepository costSplits;
    private final com.poms.repository.PoLineChargeRepository lineCharges;
    private final org.springframework.beans.factory.ObjectProvider<InvoiceService> invoiceService;   // line budget check (lazy: no cycle)

    @org.springframework.beans.factory.annotation.Autowired
    private ClientService clientService;   // a project is saved under a client

    public PurchaseOrderService(ProjectRepository projects, PurchaseOrderRepository orders, PoLineItemRepository lineItems,
                                PoAssignmentRepository assignments, VacantPositionRepository vacancies,
                                InvoiceRepository invoices, SettingsService settings, AuditService audit,
                                EmployeeRewardRepository rewards, SpocProfileRepository spocProfiles, ClockService clock,
                                com.poms.repository.CostSplitRepository costSplits,
                                com.poms.repository.PoLineChargeRepository lineCharges,
                                org.springframework.beans.factory.ObjectProvider<InvoiceService> invoiceService) {
        this.invoiceService = invoiceService;
        this.lineCharges = lineCharges;
        this.costSplits = costSplits;
        this.rewards = rewards;
        this.clock = clock;
        this.spocProfiles = spocProfiles;
        this.projects = projects; this.orders = orders; this.lineItems = lineItems;
        this.assignments = assignments; this.vacancies = vacancies;
        this.invoices = invoices; this.settings = settings; this.audit = audit;
    }

    // ------------------------------------------------------------------ slot accounting

    /**
     * Per line item: how many of its headcount slots are taken.
     * occupied = active assignments + open vacancies, except that an employee who is leaving and
     * already has an OPEN replacement vacancy counts once (the vacancy represents their slot).
     */
    public record SlotUsage(long active, long openVacancies, long occupied) {}

    @Transactional(readOnly = true)
    public Map<Long, SlotUsage> slotUsage() {
        List<VacantPosition> open = vacancies.findAllWithDetails().stream()
                .filter(v -> v.getStatus().isLive() && v.hasPo()).toList();
        Set<Long> leaversWithOpenVacancy = open.stream().filter(v -> v.getVacatedBy() != null)
                .map(v -> v.getVacatedBy().getId()).collect(Collectors.toSet());
        Map<Long, long[]> acc = new HashMap<>(); // [active, vacancies, occupied]
        for (PoAssignment a : assignments.findAllWithDetails()) {
            if (!a.isActive()) continue;
            long[] c = acc.computeIfAbsent(a.getLineItem().getId(), k -> new long[3]);
            c[0]++;
            if (!leaversWithOpenVacancy.contains(a.getEmployee().getId())) c[2]++;
        }
        for (VacantPosition v : open) {
            long[] c = acc.computeIfAbsent(v.getLineItem().getId(), k -> new long[3]);
            c[1]++; c[2]++;
        }
        // filled by someone whose hiring date isn't known yet: not on the line (nor billed) yet, but the slot is theirs
        for (VacantPosition v : vacancies.findAllWithDetails()) {
            if (v.getStatus() != VacancyStatus.FILLED || !v.hasPo() || v.getFilledBy() == null || !v.getFilledBy().isHireDatePending()) continue;
            acc.computeIfAbsent(v.getLineItem().getId(), k -> new long[3])[2]++;
        }
        Map<Long, SlotUsage> out = new HashMap<>();
        acc.forEach((k, c) -> out.put(k, new SlotUsage(c[0], c[1], c[2])));
        return out;
    }

    public static long available(PoLineItem li, Map<Long, SlotUsage> usage) {
        SlotUsage u = usage.getOrDefault(li.getId(), new SlotUsage(0, 0, 0));
        return Math.max(0, slots(li.getHeadcount()) - u.occupied());
    }

    // ------------------------------------------------------------------ projects

    @Transactional(readOnly = true)
    public List<ProjectDto> listProjects() {
        Map<Long, Long> poCounts = orders.findAll().stream()
                .collect(Collectors.groupingBy(p -> p.getProject().getId(), Collectors.counting()));
        Map<Long, Long> sharedCounts = new HashMap<>();
        sharedProjects().values().forEach(m -> m.keySet().forEach(pid -> sharedCounts.merge(pid, 1L, Long::sum)));
        return projects.findAll().stream()
                .sorted(Comparator.comparing(Project::getName))
                .map(p -> new ProjectDto(p.getId(), p.getName(), p.getClientName(), p.getClient() == null ? null : p.getClient().getId(), p.getDescription(),
                        poCounts.getOrDefault(p.getId(), 0L).intValue(), sharedCounts.getOrDefault(p.getId(), 0L).intValue(), p.getSpocName(), p.getSpocEmail()))
                .toList();
    }

    @Transactional
    public ProjectDto createProject(ProjectRequest req) {
        if (projects.existsByNameIgnoreCase(req.name().trim()))
            throw ApiException.conflict("Project already exists.", Map.of("name", "A project with this name already exists."));
        Project p = projects.save(new Project(req.name().trim(), null, req.description()));
        p.setClient(clientService.resolve(req.clientId(), req.clientName()));
        String[] projectSpoc = com.poms.security.Access.can(Permission.PROJECT_SPOC)
                ? spoc(req.spocName(), req.spocEmail()) : new String[]{null, null};   // the project SPOC is its own permission
        p.setSpocName(projectSpoc[0]); p.setSpocEmail(projectSpoc[1]);
        audit.record("PROJECT_CREATED", "Project", p.getId(), p.getName(), Objects.toString(p.getClientName(), "no client") + (p.getSpocName() == null ? "" : "; SPOC " + p.getSpocName()));
        return new ProjectDto(p.getId(), p.getName(), p.getClientName(), p.getClient() == null ? null : p.getClient().getId(), p.getDescription(), 0, 0, p.getSpocName(), p.getSpocEmail());
    }

    @Transactional
    public ProjectDto updateProject(Long id, ProjectRequest req) {
        Project p = projects.findById(id).orElseThrow(() -> ApiException.notFound("Project " + id + " not found."));
        String name = req.name().trim();
        if (projects.existsByNameIgnoreCaseAndIdNot(name, id))
            throw ApiException.conflict("Project already exists.", Map.of("name", "Another project is already called " + name + "."));
        List<String> changes = new ArrayList<>();
        if (!p.getName().equals(name)) changes.add("renamed from " + p.getName());
        com.poms.domain.Client client = clientService.resolve(req.clientId(), req.clientName());
        if (!Objects.equals(p.getClientName(), client == null ? null : client.getName()))
            changes.add("client " + Objects.toString(p.getClientName(), "—") + " → " + (client == null ? "—" : client.getName()));
        if (!Objects.equals(p.getDescription(), blankToNull(req.description()))) changes.add("description updated");
        p.setName(name);
        p.setClient(client);
        String[] projectSpoc = com.poms.security.Access.can(Permission.PROJECT_SPOC)
                ? spoc(req.spocName(), req.spocEmail()) : new String[]{p.getSpocName(), p.getSpocEmail()};   // unchanged without the permission
        if (!Objects.equals(p.getSpocName(), projectSpoc[0]))
            changes.add("SPOC " + Objects.requireNonNullElse(p.getSpocName(), "none") + " → " + Objects.requireNonNullElse(projectSpoc[0], "none"));
        else if (!Objects.equals(p.getSpocEmail(), projectSpoc[1])) changes.add("SPOC email updated");
        p.setDescription(blankToNull(req.description()));
        p.setSpocName(projectSpoc[0]); p.setSpocEmail(projectSpoc[1]);
        audit.record("PROJECT_UPDATED", "Project", id, name, changes.isEmpty() ? "no changes" : String.join("; ", changes));
        return new ProjectDto(p.getId(), p.getName(), p.getClientName(), p.getClient() == null ? null : p.getClient().getId(), p.getDescription(), (int) orders.countByProjectId(id), 0, p.getSpocName(), p.getSpocEmail());
    }

    /** A project can only be deleted while it has no purchase orders. */
    @Transactional
    public void deleteProject(Long id) {
        Project p = projects.findById(id).orElseThrow(() -> ApiException.notFound("Project " + id + " not found."));
        long pos = orders.countByProjectId(id);
        if (pos > 0)
            throw ApiException.rule("Project " + p.getName() + " still has " + pos + " purchase order(s). Delete or move them to another project first.");
        long people = assignments.findAllWithDetails().stream().filter(a -> a.getProject() != null && a.getProject().getId().equals(id)).count()
                + vacancies.findAllWithDetails().stream().filter(v -> v.getProject() != null && v.getProject().getId().equals(id)).count();
        if (people > 0)
            throw ApiException.rule("Project " + p.getName() + " still has " + people + " person / vacancy allocation(s) on shared POs. Re-allocate them first.");
        projects.delete(p);
        audit.record("PROJECT_DELETED", "Project", id, p.getName(), null);
    }

    // ------------------------------------------------------------------ purchase orders

    @Transactional(readOnly = true)
    public List<PurchaseOrderDto> listOrders() {
        Map<Long, SlotUsage> usage = slotUsage();
        Map<Long, Map<Long, String>> shared = sharedProjects();
        return orders.findAllWithDetails().stream().map(po -> toDto(po, usage, shared)).toList();
    }

    @Transactional(readOnly = true)
    public PurchaseOrderDto getOrder(Long id) {
        return toDto(find(id), slotUsage());
    }

    @Transactional
    public PurchaseOrderDto createOrder(PurchaseOrderRequest req) {
        String number = req.poNumber().trim().toUpperCase(Locale.ROOT);
        if (orders.existsByPoNumberIgnoreCase(number))
            throw ApiException.conflict("PO number already exists.", Map.of("poNumber", "PO " + number + " already exists."));
        if (req.endDate().isBefore(req.startDate()))
            throw ApiException.rule("Invalid PO period.", Map.of("endDate", "End date must be on or after the start date."));
        Project project = projects.findById(req.projectId())
                .orElseThrow(() -> ApiException.rule("Unknown project.", Map.of("projectId", "Project not found.")));

        Set<String> seen = new HashSet<>();
        for (LineItemRequest li : req.lineItems()) {
            if (!seen.add(li.lineNumber().trim()))
                throw ApiException.conflict("Duplicate line number.", Map.of("lineItems", "Line " + li.lineNumber() + " appears twice."));
        }

        PurchaseOrder po = new PurchaseOrder(number, project, req.startDate(), req.endDate(),
                Normalizer.isBlank(req.currency()) ? settings.currency() : req.currency().toUpperCase(Locale.ROOT));
        long months = Math.max(1, ChronoUnit.MONTHS.between(req.startDate().withDayOfMonth(1), req.endDate().withDayOfMonth(1)) + 1);
        for (LineItemRequest li : req.lineItems()) po.addLineItem(newLine(li, months));
        String[] spocOf = Normalizer.isBlank(req.spocName()) && project.getSpocName() != null
                ? new String[]{project.getSpocName(), project.getSpocEmail()} // none given: the project's SPOC
                : spoc(req.spocName(), req.spocEmail());
        po.setSpocName(spocOf[0]);
        po.setSpocEmail(spocOf[1]);
        linkProjectSpoc(project, spocOf[0], spocOf[1]);
        PurchaseOrderDto dto = toDto(orders.save(po), Map.of(), Map.of());
        audit.record("PO_CREATED", "PurchaseOrder", dto.id(), number, project.getName() + ", " + req.lineItems().size() + " line(s), value " + dto.totalValue());
        return dto;
    }

    @Transactional
    public PurchaseOrderDto updateOrder(Long id, PurchaseOrderUpdateRequest req) {
        PurchaseOrder po = find(id);
        String number = req.poNumber().trim().toUpperCase(Locale.ROOT);
        if (orders.existsByPoNumberIgnoreCaseAndIdNot(number, id))
            throw ApiException.conflict("PO number already exists.", Map.of("poNumber", "PO " + number + " already exists."));
        if (req.endDate().isBefore(req.startDate()))
            throw ApiException.rule("Invalid PO period.", Map.of("endDate", "End date must be on or after the start date."));
        Project project = projects.findById(req.projectId())
                .orElseThrow(() -> ApiException.rule("Unknown project.", Map.of("projectId", "Project not found.")));
        List<String> changes = new ArrayList<>();
        if (!po.getPoNumber().equals(number)) changes.add("number " + po.getPoNumber() + " → " + number);
        if (!po.getProject().getId().equals(project.getId())) changes.add("project → " + project.getName());
        if (!po.getStartDate().equals(req.startDate()) || !po.getEndDate().equals(req.endDate()))
            changes.add("period " + req.startDate() + " → " + req.endDate());
        String currency = req.currency().toUpperCase(Locale.ROOT);
        if (!po.getCurrency().equals(currency)) changes.add("currency → " + currency);
        String[] spocOf = spoc(req.spocName(), req.spocEmail());
        String spoc = spocOf[0], spocEmail = spocOf[1];
        if (!Objects.equals(po.getSpocName(), spoc)) changes.add("SPOC " + Objects.requireNonNullElse(po.getSpocName(), "none") + " → " + Objects.requireNonNullElse(spoc, "none"));
        po.setSpocName(spoc);
        po.setSpocEmail(spocEmail);
        po.setPoNumber(number);
        if (!ClientService.sameClient(po.getProject(), project)) refuseClientMove(po, project);
        po.setProject(project);
        linkProjectSpoc(project, spoc, spocEmail);
        po.setStartDate(req.startDate());
        po.setEndDate(req.endDate());
        long months = poMonths(po);
        boolean budgetsChanged = false;
        for (PoLineItem li : po.getLineItems()) {
            BigDecimal b = lineBudget(li.getMonthlyRate(), li.getHeadcount(), months);
            if (li.getAllocatedAmount().compareTo(b) != 0) { li.setAllocatedAmount(b); budgetsChanged = true; }
        }
        if (budgetsChanged) changes.add("line budgets recalculated for " + months + " months");
        po.setCurrency(currency);
        orders.flush();
        audit.record("PO_UPDATED", "PurchaseOrder", id, number, changes.isEmpty() ? "no changes" : String.join("; ", changes));
        return toDto(po, slotUsage());
    }

    /**
     * Updates an existing PO from a file in one go (all or nothing): the header (period, currency, SPOC) where the file
     * has a value, then each file line by line number: an existing line gets the file's rate / headcount / description,
     * a new line number is added. Lines missing from the file are left unchanged.
     */
    @Transactional
    public PurchaseOrderDto updateFromFile(Long id, PoFileUpdateRequest req) {
        PurchaseOrder po = find(id);
        List<FileLine> fileLines = req.lines() == null ? List.of() : req.lines();
        Set<String> seen = new HashSet<>();
        for (FileLine l : fileLines)
            if (!seen.add(l.lineNumber().trim().toUpperCase(Locale.ROOT)))
                throw ApiException.conflict("Duplicate line number.", Map.of("lines", "Line " + l.lineNumber() + " appears twice in the file."));
        String spocName = Normalizer.isBlank(req.spocName()) ? po.getSpocName() : req.spocName();
        String spocEmail = Normalizer.isBlank(req.spocEmail()) ? (Normalizer.isBlank(req.spocName()) ? po.getSpocEmail() : null) : req.spocEmail();
        updateOrder(id, new PurchaseOrderUpdateRequest(po.getPoNumber(), po.getProject().getId(),
                req.startDate() != null ? req.startDate() : po.getStartDate(), req.endDate() != null ? req.endDate() : po.getEndDate(),
                Normalizer.isBlank(req.currency()) ? po.getCurrency() : req.currency(), spocName, spocEmail));
        int updated = 0, added = 0;
        for (FileLine l : fileLines) {
            String no = l.lineNumber().trim();
            PoLineItem li = po.getLineItems().stream().filter(x -> x.getLineNumber().equalsIgnoreCase(no)).findFirst().orElse(null);
            if (li != null) {
                String desc = Normalizer.isBlank(l.description()) ? li.getDescription() : l.description().trim();
                BigDecimal rate = l.monthlyRate() != null ? l.monthlyRate() : li.getMonthlyRate();
                BigDecimal hc = l.headcount() != null ? l.headcount() : li.getHeadcount();
                boolean same = desc.equals(li.getDescription()) && rate.compareTo(li.getMonthlyRate()) == 0 && hc.compareTo(li.getHeadcount()) == 0;
                if (same) continue;
                updateLineItem(id, li.getId(), new LineItemUpdateRequest(li.getLineNumber(), desc, rate, hc, null,
                        req.applyRateToCurrent() && rate.compareTo(li.getMonthlyRate()) != 0, null, li.getPositionBudget()));
                updated++;
            } else {
                if (Normalizer.isBlank(l.description()) || l.monthlyRate() == null || l.headcount() == null)
                    throw ApiException.rule("Line " + no + " is new, so it needs a description, a rate and a headcount.",
                            Map.of("lines", "Line " + no + ": fill in the description, rate and headcount."));
                addLineItem(id, new LineItemRequest(no, l.description().trim(), l.monthlyRate(), l.headcount(), null, null));
                added++;
            }
        }
        audit.record("PO_UPDATED_FROM_FILE", "PurchaseOrder", id, po.getPoNumber(), updated + " line(s) updated, " + added + " added");
        return toDto(find(id), slotUsage());
    }

    /**
     * Deletes a PO created by mistake. Refused once anyone has ever been assigned to it or it has been
     * invoiced: such a PO is part of the audit trail and should be closed instead.
     */
    @Transactional
    public void deleteOrder(Long id) {
        PurchaseOrder po = find(id);
        if (costSplits.countSharesOnPo(id) > 0)
            throw ApiException.rule("PO " + po.getPoNumber() + " carries part of someone's cost through a cost split, so it can't be deleted. Close it instead.");
        long charged = lineCharges.countByLineItemPurchaseOrderId(id);
        if (charged > 0)
            throw ApiException.rule("PO " + po.getPoNumber() + " has " + charged + " line charge(s) on it, so it can't be deleted. Remove them or close the PO instead.");
        long rewarded = rewards.countByLineItemPurchaseOrderId(id);
        if (rewarded > 0)
            throw ApiException.rule("PO " + po.getPoNumber() + " has " + rewarded + " one-time reward(s) billed on it, so it can't be deleted. Close it instead.");
        long used = assignments.countByLineItemPurchaseOrderId(id);
        if (used > 0)
            throw ApiException.rule("PO " + po.getPoNumber() + " has " + used + " employee assignment(s) in its history, so it can't be deleted. Close it instead to keep the record.");
        List<String> billed = invoices.findNumbersByPoNumber(po.getPoNumber());
        if (!billed.isEmpty())
            throw ApiException.rule("PO " + po.getPoNumber() + " appears on issued invoice(s) " + String.join(", ", billed) + ". Close it instead, or delete those invoices first.");
        vacancies.deleteAll(vacancies.findByLineItemPurchaseOrderId(id));
        orders.delete(po);
        audit.record("PO_DELETED", "PurchaseOrder", id, po.getPoNumber(), po.getProject().getName() + ", value " + po.getTotalValue());
    }


    // ================================================================== delete a PO with everything on it

    /** Someone on the PO: whether they're on it now (or about to join) and so will be flagged as needing a PO. */
    public record PurgePerson(Long id, String employeeId, String name, String status, boolean joiningSoon, boolean needsPo) {}
    public record PurgeImpact(Long poId, String poNumber, String projectName, int lineItems, List<PurgePerson> people,
                              int allocations, List<String> invoicesDeleted, List<String> invoicesChanged, int openPositions,
                              int costSplits, int lineCharges, int rewards) {}

    /** What deleting this PO with everything on it would remove, and who would be flagged as needing a PO. */
    @Transactional(readOnly = true)
    public PurgeImpact purgeImpact(Long id) { return purge(find(id), false); }

    /**
     * Deletes a PO added by mistake with everything recorded on it: allocations, invoices (an invoice that also bills
     * other POs only loses this PO's lines), cost splits, line charges and rewards. Nobody is deleted: people on it now
     * or about to join stay hired and get the "needs a PO" notification, ready to be put on the right PO; its vacant
     * positions stay too, without a PO. Needs its own permission and the PO number typed to confirm.
     */
    @Transactional
    public PurgeImpact deleteWithEverything(Long id, String confirmPoNumber) {
        PurchaseOrder po = find(id);
        if (confirmPoNumber == null || !confirmPoNumber.trim().equalsIgnoreCase(po.getPoNumber()))
            throw ApiException.rule("Type the PO number to confirm.", Map.of("confirm", "Type " + po.getPoNumber() + " exactly."));
        return purge(po, true);
    }

    private PurgeImpact purge(PurchaseOrder po, boolean apply) {
        Long id = po.getId();
        java.time.LocalDate today = clock.today();
        Project project = po.getProject();
        List<PoAssignment> onPo = assignments.findByLineItemPurchaseOrderId(id);
        List<VacantPosition> positions = vacancies.findByLineItemPurchaseOrderId(id);
        List<CostSplit> splits = costSplits.findTouchingPo(id);
        List<PoLineCharge> charges = lineCharges.findByLineItemPurchaseOrderIdOrderByStartDateDescIdDesc(id);
        List<EmployeeReward> poRewards = rewards.findByLineItemPurchaseOrderId(id);
        List<Invoice> touched = com.poms.security.ClientVisibility.unrestricted(() -> invoices.findTouchingPo(po.getPoNumber()));
        List<String> deleted = new ArrayList<>(), changed = new ArrayList<>();
        for (Invoice inv : touched) {
            boolean onlyThis = inv.getLines().stream().allMatch(l -> l.getPoNumber() == null || l.getPoNumber().equalsIgnoreCase(po.getPoNumber()));
            (onlyThis ? deleted : changed).add(inv.getInvoiceNumber());
        }

        // people: those on it now (or starting later) with no allocation elsewhere get flagged as needing a PO
        Map<Long, PurgePerson> people = new LinkedHashMap<>();
        Map<Employee, PoAssignment> flag = new LinkedHashMap<>();
        for (PoAssignment a : onPo) {
            Employee e = a.getEmployee();
            boolean current = a.isActive() && e.getStatus() != EmployeeStatus.RESIGNED;
            boolean elsewhere = com.poms.security.ClientVisibility.unrestricted(() -> assignments.findByEmployeeIdOrderByStartDateDesc(e.getId())).stream()
                    .anyMatch(o -> o.isActive() && !o.getLineItem().getPurchaseOrder().getId().equals(id));
            boolean needs = current && !elsewhere;
            if (needs) flag.merge(e, a, (x, y) -> x.getStartDate().isBefore(y.getStartDate()) ? x : y);
            boolean joining = (e.getHireDate() != null && e.getHireDate().isAfter(today)) || a.getStartDate().isAfter(today);
            PurgePerson prev = people.get(e.getId());
            people.put(e.getId(), new PurgePerson(e.getId(), e.getEmployeeId(), e.getFullName(), e.getStatus().name(),
                    joining || (prev != null && prev.joiningSoon()), needs || (prev != null && prev.needsPo())));
        }
        long live = positions.stream().filter(v -> v.getStatus().isLive()).count();
        PurgeImpact impact = new PurgeImpact(id, po.getPoNumber(), project == null ? null : project.getName(), po.getLineItems().size(),
                new ArrayList<>(people.values()), onPo.size(), deleted, changed, (int) live, splits.size(), charges.size(), poRewards.size());
        if (!apply) return impact;

        // 1. invoices: whole ones for this PO go; mixed ones lose this PO's lines
        for (Invoice inv : touched) {
            if (deleted.contains(inv.getInvoiceNumber())) invoices.delete(inv);
            else inv.dropPo(po.getPoNumber());
        }
        // 2. billing records on its lines
        costSplits.deleteAll(splits);
        lineCharges.deleteAll(charges);
        rewards.deleteAll(poRewards);
        // 3. positions stay, without a PO (an open one shows as waiting for a PO)
        for (VacantPosition v : positions) {
            if (v.getProject() == null) v.setProject(project);
            v.setLineItem(null);
        }
        // 4. people on it now: a filled position without a PO puts them in "needs a PO", the same as onboarding before
        //    the PO arrives; assigning the right PO line to it puts them on that line from their start
        for (var en : flag.entrySet()) {
            Employee e = en.getKey(); PoAssignment a = en.getValue();
            VacantPosition held = positions.stream().filter(v -> v.getStatus() == VacancyStatus.FILLED && v.getFilledBy() != null
                    && v.getFilledBy().getId().equals(e.getId())).findFirst().orElse(null);
            if (held == null) {
                held = new VacantPosition(null, a.getMonthlyRate(), e.getRole() != null ? e.getRole() : a.getLineItem().getDescription(), null, a.getStartDate());
                held.setProject(project);
                held.setTeam(e.getTeam());
                held.setPositionBudget(e.getPositionBudget());
                held.setNotes("Was on PO " + po.getPoNumber() + " line " + a.getLineItem().getLineNumber() + ", deleted by mistake; assign the right PO line");
                held.fill(e, a.getStartDate());
                vacancies.save(held);
            }
            audit.record("EMPLOYEE_NEEDS_PO", "Employee", e.getId(), e.getEmployeeId(),
                    "PO " + po.getPoNumber() + " was deleted: needs a PO line (position " + held.getCode() + ")");
        }
        // 5. allocations, then the PO and its lines
        assignments.deleteAll(onPo);
        assignments.flush();
        orders.delete(po);
        audit.record("PO_DELETED_WITH_EVERYTHING", "PurchaseOrder", id, po.getPoNumber(),
                (project == null ? "" : project.getName() + ": ") + onPo.size() + " allocation(s), " + deleted.size() + " invoice(s) deleted"
                        + (changed.isEmpty() ? "" : ", lines removed from " + String.join(", ", changed)) + ", " + splits.size() + " cost split(s), "
                        + charges.size() + " line charge(s), " + poRewards.size() + " reward(s); " + flag.size() + " person(s) now need a PO, "
                        + positions.size() + " position(s) kept without a PO");
        return impact;
    }
    @Transactional
    public PurchaseOrderDto updateLineItem(Long poId, Long lineId, LineItemUpdateRequest req) {
        PurchaseOrder po = find(poId);
        PoLineItem li = po.getLineItems().stream().filter(l -> l.getId().equals(lineId)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Line item " + lineId + " not found on PO " + po.getPoNumber() + "."));
        String number = req.lineNumber().trim();
        if (po.getLineItems().stream().anyMatch(l -> !l.getId().equals(lineId) && l.getLineNumber().equalsIgnoreCase(number)))
            throw ApiException.conflict("Duplicate line number.", Map.of("lineNumber", "Line " + number + " already exists on this PO."));
        // headcount is the PO's commercial quantity: it may be set below the people/vacancies on the line
        // (the line then simply has no free slot for new hires)
        List<String> changes = new ArrayList<>();
        boolean rateChanged = li.getMonthlyRate().compareTo(req.monthlyRate()) != 0;
        if (rateChanged) changes.add("rate " + li.getMonthlyRate() + " → " + req.monthlyRate());
        if (li.getHeadcount().compareTo(req.headcount()) != 0) changes.add("headcount " + hc(li.getHeadcount()) + " → " + hc(req.headcount()));
        BigDecimal budget = lineBudget(req.monthlyRate(), req.headcount(), poMonths(po));
        if (li.getAllocatedAmount().compareTo(budget) != 0) changes.add("budget " + li.getAllocatedAmount() + " → " + budget + " (rate × headcount × " + poMonths(po) + " months)");
        li.setLineNumber(number);
        li.setDescription(req.description().trim());
        li.setMonthlyRate(req.monthlyRate());
        li.setHeadcount(req.headcount().setScale(6, java.math.RoundingMode.HALF_UP));
        li.setAllocatedAmount(budget);
        // someone who can't see position budgets gets it blank in the form: keep the stored one
        BigDecimal newBudget = com.poms.security.Access.seesBudget() ? req.positionBudget() : li.getPositionBudget();
        if (!java.util.Objects.equals(li.getPositionBudget() == null ? null : li.getPositionBudget().stripTrailingZeros(), newBudget == null ? null : newBudget.stripTrailingZeros()))
            changes.add("position budget " + (li.getPositionBudget() == null ? "not set" : li.getPositionBudget()) + " → " + (newBudget == null ? "not set" : newBudget));
        li.setPositionBudget(newBudget);
        if (rateChanged && req.applyRateToCurrent()) {
            List<PoAssignment> current = assignments.findByLineItemIdAndActiveTrue(lineId);
            current.forEach(a -> changeRate(a, req.monthlyRate(), req.applyRateFrom()));
            vacancies.findByLineItemId(lineId).stream().filter(v -> v.getStatus().isLive())
                    .forEach(v -> v.setMonthlyRate(req.monthlyRate()));
            changes.add("new rate applied to " + current.size() + " current employee(s)"
                    + (req.applyRateFrom() == null ? " (whole period)" : " from " + req.applyRateFrom()) + "; budget unchanged");
        }
        orders.flush();
        audit.record("PO_LINE_UPDATED", "PurchaseOrder", poId, po.getPoNumber() + " / line " + number,
                changes.isEmpty() ? "details edited" : String.join("; ", changes));
        return toDto(po, slotUsage());
    }

    /** One person's rate on a line (the line's budget / PO value is not touched; invoices follow the new rate). */
    @Transactional
    public PurchaseOrderDto changeAssignmentRate(Long poId, Long assignmentId, AssignmentRateRequest req) {
        PurchaseOrder po = find(poId);
        PoAssignment a = assignments.findById(assignmentId)
                .filter(x -> x.getLineItem().getPurchaseOrder().getId().equals(poId))
                .orElseThrow(() -> ApiException.notFound("Assignment " + assignmentId + " not found on PO " + po.getPoNumber() + "."));
        // a finished allocation (resigned, moved or ended) needs its own permission; a current one needs "Unit prices & billing dates"
        if (!a.isActive() && !com.poms.security.Access.can(Permission.RATE_PAST))
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "Only a current allocation's rate can be changed. "
                    + "Changing the rate of someone who resigned or left this line needs the \"Rates of past allocations\" permission.", null);
        if (a.isActive() && !com.poms.security.Access.can(Permission.PO_PRICES))
            throw new ApiException(org.springframework.http.HttpStatus.FORBIDDEN, "Changing a current allocation's rate needs the \"Unit prices & billing dates\" permission.", null);
        if (a.getMonthlyRate().compareTo(req.monthlyRate()) == 0) throw ApiException.rule("That is already the rate.", Map.of("monthlyRate", "Enter a different rate."));
        BigDecimal old = a.getMonthlyRate();
        Employee e = a.getEmployee();
        String how = changeRate(a, req.monthlyRate(), req.effectiveFrom());
        BigDecimal linePrice = a.getLineItem().getMonthlyRate();
        if (linePrice != null) how += req.monthlyRate().compareTo(linePrice) == 0 ? " - back to the PO line price"
                : " - special unit price (PO line price " + linePrice.stripTrailingZeros().toPlainString() + ")";
        assignments.flush();
        String where = po.getPoNumber() + " / line " + a.getLineItem().getLineNumber();
        audit.record("RATE_CHANGED", "PurchaseOrder", poId, where, e.getEmployeeId() + " " + e.getFullName() + ": " + old + " → " + req.monthlyRate() + " " + how);
        audit.record("RATE_CHANGED", "Employee", e.getId(), e.getEmployeeId(), where + ": " + old + " → " + req.monthlyRate() + " " + how);
        return toDto(po, slotUsage());
    }

    /** A position budget already used for the same role (or rate) on another PO. */
    public record BudgetSuggestion(BigDecimal positionBudget, String match, List<String> sources, int uses) {}

    /**
     * For each line of a PO: position budgets already used for the same role on other POs. "Same role" = the line
     * descriptions match once case, punctuation and a trailing number are ignored (ANDROID_ESHOP_JR1 = Android_Eshop_JR).
     * Sources: the other line's own position budget, and the budgets of people / open vacancies on it. Lines with the
     * same monthly rate (same grade) are offered after that, as "same rate".
     */
    @Transactional(readOnly = true)
    public Map<Long, List<BudgetSuggestion>> positionBudgetSuggestions(Long poId) {
        PurchaseOrder po = find(poId);
        List<PurchaseOrder> all = orders.findAllWithDetails();
        Map<Long, List<PoAssignment>> byLine = new HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails()) byLine.computeIfAbsent(a.getLineItem().getId(), k -> new ArrayList<>()).add(a);
        Map<Long, List<VacantPosition>> vacByLine = new HashMap<>();
        for (VacantPosition v : vacancies.findAllWithDetails()) if (v.hasPo()) vacByLine.computeIfAbsent(v.getLineItem().getId(), k -> new ArrayList<>()).add(v);
        Map<Long, List<BudgetSuggestion>> out = new LinkedHashMap<>();
        for (PoLineItem li : po.getLineItems()) {
            String key = roleKey(li.getDescription());
            // value -> [match rank, sources]
            Map<BigDecimal, Object[]> found = new LinkedHashMap<>();
            for (PurchaseOrder other : all) {
                if (other.getId().equals(poId)) continue;
                for (PoLineItem ol : other.getLineItems()) {
                    boolean sameRole = !key.isEmpty() && key.equals(roleKey(ol.getDescription()));
                    boolean sameRate = !sameRole && ol.getMonthlyRate().compareTo(li.getMonthlyRate()) == 0 && li.getMonthlyRate().signum() > 0;
                    if (!sameRole && !sameRate) continue;
                    String where = other.getPoNumber() + " L" + ol.getLineNumber();
                    if (ol.getPositionBudget() != null) addSuggestion(found, ol.getPositionBudget(), sameRole, where + " (line budget)");
                    Map<BigDecimal, Integer> people = new TreeMap<>();
                    for (PoAssignment a : byLine.getOrDefault(ol.getId(), List.of()))
                        if (a.getEmployee().getPositionBudget() != null) people.merge(a.getEmployee().getPositionBudget().stripTrailingZeros(), 1, Integer::sum);
                    for (VacantPosition v : vacByLine.getOrDefault(ol.getId(), List.of()))
                        if (v.getStatus().isLive() && v.getPositionBudget() != null) people.merge(v.getPositionBudget().stripTrailingZeros(), 1, Integer::sum);
                    people.forEach((value, n) -> addSuggestion(found, value, sameRole, where + " (" + n + (n == 1 ? " person" : " people") + ")"));
                }
            }
            List<BudgetSuggestion> list = new ArrayList<>();
            found.forEach((value, info) -> {
                @SuppressWarnings("unchecked") List<String> sources = (List<String>) info[1];
                list.add(new BudgetSuggestion(value.setScale(2, java.math.RoundingMode.HALF_UP), ((int) info[0]) == 0 ? "SAME_ROLE" : "SAME_RATE", sources, sources.size()));
            });
            list.sort(Comparator.comparing((BudgetSuggestion s) -> s.match().equals("SAME_ROLE") ? 0 : 1)
                    .thenComparing(s -> s.sources().stream().anyMatch(x -> x.endsWith("(line budget)")) ? 0 : 1)
                    .thenComparing(BudgetSuggestion::uses, Comparator.reverseOrder()));
            out.put(li.getId(), list.size() > 5 ? list.subList(0, 5) : list);
        }
        return out;
    }

    private static void addSuggestion(Map<BigDecimal, Object[]> found, BigDecimal value, boolean sameRole, String source) {
        Object[] info = found.computeIfAbsent(value.stripTrailingZeros(), k -> new Object[]{sameRole ? 0 : 1, new ArrayList<String>()});
        if (sameRole) info[0] = 0;
        @SuppressWarnings("unchecked") List<String> s = (List<String>) info[1];
        if (!s.contains(source)) s.add(source);
    }

    /** Role key for matching lines across POs: lower case, letters/digits only, no trailing number. */
    static String roleKey(String description) {
        if (description == null) return "";
        return description.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9]", "").replaceAll("\\d+$", "");
    }

    /** Set the position budget of one line (the amount per position on the line, after our margin). */
    @Transactional
    public PurchaseOrderDto setLinePositionBudget(Long poId, Long lineId, BigDecimal budget) {
        PurchaseOrder po = find(poId);
        PoLineItem li = po.getLineItems().stream().filter(l -> l.getId().equals(lineId)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Line item " + lineId + " not found on PO " + po.getPoNumber() + "."));
        BigDecimal old = li.getPositionBudget();
        li.setPositionBudget(budget);
        orders.flush();
        audit.record("PO_LINE_UPDATED", "PurchaseOrder", poId, po.getPoNumber() + " / line " + li.getLineNumber(),
                "position budget " + (old == null ? "not set" : old) + " → " + budget);
        return toDto(po, slotUsage());
    }

    /** Move the date a person started on a line (the end stays as it is). */
    @Transactional
    public PurchaseOrderDto changeAssignmentStart(Long poId, Long assignmentId, java.time.LocalDate start) {
        return changeAssignmentPeriod(poId, assignmentId, start, null);
    }

    /**
     * Set a person's period on a line: its start, and for time that has ended its end too. The period must match the
     * person: within the PO, not before the hire date (unless this is their first allocation and it started on the
     * hire date: then the hire date moves with it), not past their last working day or contract end, and not
     * overlapping their other allocations. The current line (Hired / Resigning) has no end of its own: it runs to the
     * PO end or the last working day, and is ended by re-allocating the person or setting their last working day.
     */
    @Transactional
    public PurchaseOrderDto changeAssignmentPeriod(Long poId, Long assignmentId, java.time.LocalDate start, java.time.LocalDate end) {
        PurchaseOrder po = find(poId);
        PoAssignment a = assignments.findById(assignmentId)
                .filter(x -> x.getLineItem().getPurchaseOrder().getId().equals(poId))
                .orElseThrow(() -> ApiException.notFound("Assignment " + assignmentId + " not found on PO " + po.getPoNumber() + "."));
        Employee e = a.getEmployee();
        java.time.LocalDate old = a.getStartDate(), oldEnd = a.getEndDate();
        if (start == null) start = old;
        java.time.LocalDate myEnd = a.isActive() ? null : end != null ? end : oldEnd;
        if (a.isActive() && end != null)
            throw ApiException.rule("This is the current line.", Map.of("endDate", e.getFullName() + " is on this line now (" + e.getStatus()
                    + "), so it runs until " + (e.getLastWorkingDay() != null ? "their last working day (" + e.getLastWorkingDay() + ")" : "the PO end")
                    + ". To end it, re-allocate them to another line or set their last working day."));
        if (old.equals(start) && java.util.Objects.equals(oldEnd, myEnd))
            throw ApiException.rule("Nothing changed.", Map.of("startDate", "Pick a different date."));
        if (myEnd != null) {
            if (myEnd.isBefore(start))
                throw ApiException.rule("The period ends before it starts.", Map.of("endDate", "Pick an end on or after the start (" + start + ")."));
            // ended time may run past the PO end: billed while the line has budget (checked below)
            if (!myEnd.equals(oldEnd) && !myEnd.isBefore(clock.today()))
                throw ApiException.rule("Not a past date.", Map.of("endDate", "Time that has ended must end before today. To put them back on the line, use Assign / Re-allocate PO."));
            String limit = EmployeeService.periodEndProblem(e, myEnd);
            if (limit != null) throw ApiException.rule("Past the contract.", Map.of("endDate", limit));
        }
        java.time.LocalDate last = myEnd != null ? myEnd : po.getEndDate();
        if (myEnd == null && e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(last)) last = e.getLastWorkingDay();
        if (myEnd == null && e.getContractEndDate() != null && e.getContractEndDate().isBefore(last)) last = e.getContractEndDate();
        if (start.isAfter(last))
            throw ApiException.rule("Start date after the allocation ends.", Map.of("startDate", "This allocation ends on " + last + ", so it must start on or before that."));
        List<PoAssignment> mine = com.poms.security.ClientVisibility.unrestricted(() -> assignments.findByEmployeeIdOrderByStartDateDesc(e.getId()));
        for (PoAssignment b : mine) {
            if (b.getId().equals(a.getId())) continue;
            boolean overlaps = (b.getEndDate() == null || !b.getEndDate().isBefore(start)) && (myEnd == null || !b.getStartDate().isAfter(myEnd));
            if (overlaps) {
                String where = !visibility.seesAssignment(b.getId()) ? "a PO of a client you don't have access to"
                        : b.getLineItem().getPurchaseOrder().getPoNumber() + " line " + b.getLineItem().getLineNumber();
                throw ApiException.rule("Overlaps another allocation.", Map.of("startDate", e.getFullName() + " is on " + where + " from " + b.getStartDate()
                        + (b.getEndDate() == null ? "" : " to " + b.getEndDate()) + ". Pick a date after " + (b.getEndDate() == null ? b.getStartDate() : b.getEndDate()) + "."));
            }
        }
        boolean first = mine.stream().allMatch(b -> b.getId().equals(a.getId()) || b.getStartDate().isAfter(old));
        String hireNote = "";
        if (e.getHireDate() != null && start.isBefore(e.getHireDate())) {
            if (!(first && old.equals(e.getHireDate())))
                throw ApiException.rule("Before the hire date.", Map.of("startDate", e.getFullName() + " was hired on " + e.getHireDate() + "."));
        }
        if (first && e.getHireDate() != null && old.equals(e.getHireDate())) {
            e.setHireDate(start);
            hireNote = "; hire date moved too";
        }
        a.setStartDate(start);
        if (!a.isActive()) { a.setEndDate(myEnd); a.setBillPastPoEnd(myEnd.isAfter(po.getEndDate())); }
        assignments.flush();
        invoiceService.getObject().checkPastPoEndBudget(a);   // time after the PO end: only within the line's budget
        String where = po.getPoNumber() + " / line " + a.getLineItem().getLineNumber();
        String what = (old.equals(start) ? "" : "start " + old + " → " + start)
                + (java.util.Objects.equals(oldEnd, myEnd) ? "" : (old.equals(start) ? "" : ", ") + "end " + oldEnd + " → " + myEnd) + hireNote;
        String action = java.util.Objects.equals(oldEnd, myEnd) ? "START_DATE_CHANGED" : "LINE_PERIOD_CHANGED";
        audit.record(action, "PurchaseOrder", poId, where, e.getEmployeeId() + " " + e.getFullName() + ": " + what);
        audit.record(action, "Employee", e.getId(), e.getEmployeeId(), where + ": " + what);
        return toDto(po, slotUsage());
    }

    @Transactional
    public PurchaseOrderDto changeVacancyRate(Long poId, Long vacancyId, VacancyRateRequest req) {
        PurchaseOrder po = find(poId);
        VacantPosition v = vacancies.findById(vacancyId)
                .filter(x -> x.hasPo() && x.getLineItem().getPurchaseOrder().getId().equals(poId))
                .orElseThrow(() -> ApiException.notFound("Vacancy " + vacancyId + " not found on PO " + po.getPoNumber() + "."));
        if (!v.getStatus().isLive()) throw ApiException.rule("Only an open vacancy's rate can be changed.");
        BigDecimal old = v.getMonthlyRate();
        v.setMonthlyRate(req.monthlyRate());
        audit.record("RATE_CHANGED", "PurchaseOrder", poId, po.getPoNumber() + " / line " + v.getLineItem().getLineNumber(),
                "vacancy " + v.getCode() + ": " + old + " → " + req.monthlyRate());
        return toDto(po, slotUsage());
    }

    /**
     * New rate for a current allocation. No date (or a date on/before its start) corrects the rate for the whole
     * allocation; a later date closes it the day before and continues on the same line at the new rate.
     */
    private String changeRate(PoAssignment a, BigDecimal rate, java.time.LocalDate from) {
        if (from == null || !from.isAfter(a.getStartDate())) {
            a.setMonthlyRate(rate);
            return "(whole allocation since " + a.getStartDate() + ")";
        }
        Employee e = a.getEmployee();
        java.time.LocalDate last = ProRata.max(a.getLineItem().getPurchaseOrder().getEndDate(), a.getPastEndUntil());
        if (e.getLastWorkingDay() != null && e.getLastWorkingDay().isBefore(last)) last = e.getLastWorkingDay();
        if (!a.isActive() && a.getEndDate() != null && a.getEndDate().isBefore(last)) last = a.getEndDate();
        if (from.isAfter(last))
            throw ApiException.rule("Date after the allocation ends.", Map.of("effectiveFrom", e.getFullName() + "'s allocation ends on " + last + "."));
        boolean ended = !a.isActive();
        java.time.LocalDate endedOn = a.getEndDate();
        String endReason = a.getEndReason();
        a.close(from.minusDays(1), "RATE_CHANGE");
        PoAssignment next = new PoAssignment(e, a.getLineItem(), from, rate);
        next.setProject(a.getProject());
        next.setBillPastPoEnd(a.isBillPastPoEnd());
        next.setPastEndUntil(a.getPastEndUntil());
        if (ended) next.close(endedOn, endReason);       // the new rate ends when the allocation did
        assignments.save(next);
        moveSplits(a, next, from, rate);
        return "(from " + from + "; old rate until " + from.minusDays(1) + ")";
    }

    /**
     * A price change from a date: cost splits of the old allocation from that date on go with the new one, so the
     * split keeps its percentages of the new unit price. A split running across the date is divided at it.
     */
    private void moveSplits(PoAssignment old, PoAssignment next, java.time.LocalDate from, BigDecimal rate) {
        for (CostSplit s : costSplits.findByAssignmentIdAndStatus(old.getId(), CostSplit.ACTIVE)) {
            if (s.getEndDate().isBefore(from)) continue;
            if (!s.getStartDate().isBefore(from)) { s.setAssignment(next); continue; }
            CostSplit rest = new CostSplit(s.getEmployee(), next, from, s.getEndDate(), rate, s.getNote(), s.getCreatedBy());
            for (CostSplitShare sh : s.getShares())
                rest.addShare(new CostSplitShare(sh.getLineItem(), sh.getFraction(),
                        rate.multiply(sh.getFraction()).setScale(2, java.math.RoundingMode.HALF_UP)));
            s.setEndDate(from.minusDays(1));
            costSplits.save(rest);
        }
    }

    @Transactional
    public PurchaseOrderDto deleteLineItem(Long poId, Long lineId) {
        PurchaseOrder po = find(poId);
        PoLineItem li = po.getLineItems().stream().filter(l -> l.getId().equals(lineId)).findFirst()
                .orElseThrow(() -> ApiException.notFound("Line item " + lineId + " not found on PO " + po.getPoNumber() + "."));
        if (assignments.countByLineItemId(lineId) > 0 || vacancies.countByLineItemId(lineId) > 0 || rewards.countByLineItemId(lineId) > 0
                || costSplits.countSharesOnLine(lineId) > 0 || lineCharges.countByLineItemId(lineId) > 0)
            throw ApiException.rule("Line " + li.getLineNumber() + " has employee, vacancy, reward, cost split or line charge history, so it can't be deleted. Reduce its headcount or close the PO instead.");
        if (po.getLineItems().size() == 1)
            throw ApiException.rule("A PO needs at least one line item. Delete the whole PO instead.");
        po.getLineItems().remove(li);
        orders.flush();
        audit.record("PO_LINE_DELETED", "PurchaseOrder", poId, po.getPoNumber() + " / line " + li.getLineNumber(), li.getDescription());
        return toDto(po, slotUsage());
    }

    @Transactional
    public PurchaseOrderDto addLineItem(Long poId, LineItemRequest req) {
        PurchaseOrder po = find(poId);
        if (po.getLineItems().stream().anyMatch(l -> l.getLineNumber().equalsIgnoreCase(req.lineNumber().trim())))
            throw ApiException.conflict("Duplicate line number.", Map.of("lineNumber", "Line " + req.lineNumber() + " already exists on this PO."));
        long months = Math.max(1, ChronoUnit.MONTHS.between(po.getStartDate().withDayOfMonth(1), po.getEndDate().withDayOfMonth(1)) + 1);
        po.addLineItem(newLine(req, months));
        orders.saveAndFlush(po);
        audit.record("PO_LINE_ADDED", "PurchaseOrder", poId, po.getPoNumber() + " / line " + req.lineNumber().trim(), req.description());
        return toDto(po, slotUsage());
    }

    @Transactional
    public PurchaseOrderDto setStatus(Long poId, String status) {
        PurchaseOrder po = find(poId);
        try {
            po.setStatus(PoStatus.valueOf(status.trim().toUpperCase(Locale.ROOT)));
        } catch (IllegalArgumentException e) {
            throw ApiException.rule("Status must be ACTIVE or CLOSED.");
        }
        audit.record("PO_STATUS_CHANGED", "PurchaseOrder", poId, po.getPoNumber(), po.getStatus().name());
        return toDto(po, slotUsage());
    }

    /**
     * A project without its own SPOC takes the SPOC of its PO, so the SPOC also covers the project's positions
     * that have no PO yet. A project that already has a SPOC keeps it.
     */
    private void linkProjectSpoc(Project project, String spoc, String email) {
        if (project == null || spoc == null || project.getSpocName() != null) return;
        project.setSpocName(spoc);
        project.setSpocEmail(email);
        audit.record("PROJECT_UPDATED", "Project", project.getId(), project.getName(), "SPOC → " + spoc + " (from its PO)");
    }

    /** Set or clear the SPOC on several POs at once (Project SPOC page). */
    @Transactional
    public List<PurchaseOrderDto> assignSpoc(SpocAssignRequest req) {
        String[] spocOf = spoc(req.spocName(), req.spocEmail());
        String spoc = spocOf[0], email = spocOf[1];
        List<PurchaseOrder> list = orders.findAllById(req.poIds());
        if (list.size() != new HashSet<>(req.poIds()).size()) throw ApiException.rule("One or more POs were not found.");
        for (PurchaseOrder po : list) {
            String before = po.getSpocName();
            po.setSpocName(spoc);
            po.setSpocEmail(email);
            linkProjectSpoc(po.getProject(), spoc, email);
            if (!Objects.equals(before, spoc))
                audit.record("PO_UPDATED", "PurchaseOrder", po.getId(), po.getPoNumber(),
                        "SPOC " + Objects.requireNonNullElse(before, "none") + " → " + Objects.requireNonNullElse(spoc, "none"));
        }
        orders.flush();
        Map<Long, SlotUsage> usage = slotUsage();
        Map<Long, Map<Long, String>> shared = sharedProjects();
        return list.stream().map(po -> toDto(po, usage, shared)).toList();
    }

    /** A position budget, or nothing when the signed-in user may not see position budgets. */
    static BigDecimal budgetIfSeen(BigDecimal b) { return com.poms.security.Access.seesBudget() ? b : null; }

    private static String trimToNull(String s) { return s == null || s.isBlank() ? null : s.trim().replaceAll("\\s+", " "); }

    /** [name, email] for a PO's SPOC: a name matching a SPOC profile takes the profile's spelling, and its email when none is given. */
    private String[] spoc(String name, String email) {
        String n = trimToNull(name), e = trimToNull(email);
        // the same e-mail address (whatever its upper/lower case) is the same SPOC: they keep the name and profile
        // they already have, instead of a second SPOC appearing under a slightly different name
        if (e != null) {
            java.util.Optional<String[]> known = spocProfiles.findFirstByEmailIgnoreCaseOrderByIdAsc(e).map(p -> new String[]{p.getName(), p.getEmail()})
                    .or(() -> orders.findFirstBySpocEmailIgnoreCaseAndSpocNameIsNotNullOrderByIdAsc(e).map(o -> new String[]{o.getSpocName(), o.getSpocEmail()}))
                    .or(() -> projects.findFirstBySpocEmailIgnoreCaseAndSpocNameIsNotNullOrderByIdAsc(e).map(p -> new String[]{p.getSpocName(), p.getSpocEmail()}));
            if (known.isPresent()) return known.get();
        }
        if (n == null) return new String[]{null, e};
        return spocProfiles.findByNameIgnoreCase(n)
                .map(p -> new String[]{p.getName(), e != null ? e : p.getEmail()})
                .orElse(new String[]{n, e});
    }

    // ------------------------------------------------------------------ positions opened by hand (PO optional)

    /** Opens a vacant position on a project, on a PO line or (PO not received yet) with no PO. */
    @Transactional
    public com.poms.web.dto.EmployeeDtos.VacancyDto createVacancy(VacancyCreateRequest req) {
        Project p = projects.findById(req.projectId()).orElseThrow(() -> ApiException.rule("Project not found.",
                Map.of("projectId", "Selected project does not exist.")));
        PoLineItem li = req.lineItemId() == null ? null : usableLine(req.lineItemId(), "lineItemId");
        if (li != null) ClientService.requireSameClient(p, li.getPurchaseOrder(), "poId");
        if (li != null) checkDuplicateVacancy(li, req.allowDuplicate());
        BigDecimal rate = req.monthlyRate() != null ? req.monthlyRate() : li == null ? null : li.getMonthlyRate();
        VacantPosition v = new VacantPosition(li, rate, req.role().trim(), null, req.availableFrom());
        v.setProject(p);
        v.setPositionBudget(req.positionBudget() != null && com.poms.security.Access.seesBudget() ? req.positionBudget() : li == null ? null : li.getPositionBudget());
        v.setNotes(req.notes() == null || req.notes().isBlank() ? null : req.notes().trim());
        if (com.poms.security.Access.can(Permission.TEAMS)) v.setTeam(req.team());   // the team is its own permission
        v.setSeniority(req.seniority());
        vacancies.save(v);
        if (li != null)
            audit.record("VACANCY_CREATED", "PurchaseOrder", li.getPurchaseOrder().getId(), li.getPurchaseOrder().getPoNumber() + " / line " + li.getLineNumber(),
                    "vacancy " + v.getCode() + " " + v.getRole() + " for " + p.getName());
        else
            audit.record("VACANCY_CREATED", "Project", p.getId(), p.getName(), "vacancy " + v.getCode() + " " + v.getRole() + " - PO missing");
        return DtoMapper.vacancy(v, clock.today());
    }

    /** Assigns the PO line to a position that was opened before its PO arrived. */
    @Transactional
    public com.poms.web.dto.EmployeeDtos.VacancyDto assignVacancyPo(Long vacancyId, VacancyPoRequest req) {
        VacantPosition v = vacancies.findById(vacancyId).orElseThrow(() -> ApiException.notFound("Vacancy " + vacancyId + " not found."));
        // filled before its PO arrived (onboarded without a PO): the person moves onto the line with it
        Employee hiredWithoutPo = v.getStatus() == VacancyStatus.FILLED && !v.hasPo() && v.getFilledBy() != null
                && !v.getFilledBy().isHireDatePending()
                && assignments.findFirstByEmployeeIdAndActiveTrue(v.getFilledBy().getId()).isEmpty() ? v.getFilledBy() : null;
        boolean waitingForDate = v.getStatus() == VacancyStatus.FILLED && v.getFilledBy() != null && v.getFilledBy().isHireDatePending();
        if (!v.getStatus().isLive() && hiredWithoutPo == null && !waitingForDate) throw ApiException.rule("Only an open position can be put on a PO.");
        if (v.hasPo()) throw ApiException.rule("This position is already on PO " + v.getLineItem().getPurchaseOrder().getPoNumber() + ".");
        PoLineItem li = usableLine(req.lineItemId(), "lineItemId");
        ClientService.requireSameClient(v.getProject(), li.getPurchaseOrder(), "lineItemId");
        if (v.getProject() == null) v.setProject(li.getPurchaseOrder().getProject());
        // since when they work without a PO (never before the hiring date)
        WaitingForPoService.Period waited = hiredWithoutPo == null ? null
                : WaitingForPoService.period(v, assignments.findByEmployeeIdOrderByStartDateDesc(hiredWithoutPo.getId()));
        java.time.LocalDate startedWithoutPo = waited != null ? waited.from() : v.getFilledAt();
        BigDecimal budgetBefore = v.getPositionBudget();
        v.setLineItem(li);
        // someone already works on it: the price until now was temporary, from here on it is the PO line's
        BigDecimal temporary = v.getStatus() == VacancyStatus.FILLED ? v.getMonthlyRate() : null;
        if (req.monthlyRate() != null) v.setMonthlyRate(req.monthlyRate());
        else if (v.getMonthlyRate() == null || v.getStatus() == VacancyStatus.FILLED) v.setMonthlyRate(li.getMonthlyRate());
        String priceNote = temporary == null || v.getMonthlyRate() == null || temporary.compareTo(v.getMonthlyRate()) == 0 ? ""
                : "; temporary unit price " + temporary.toPlainString() + " → " + v.getMonthlyRate().toPlainString();
        // the budget it was opened with stays, unless another one is given now; with none, the line's. Someone already hired has their own.
        if (req.positionBudget() != null && v.getStatus().isLive() && com.poms.security.Access.seesBudget()) v.setPositionBudget(req.positionBudget());
        else v.setPositionBudget(v.getPositionBudget());
        BigDecimal budgetNow = v.getPositionBudget();
        String budgetNote = budgetNow == null || budgetBefore != null && budgetBefore.compareTo(budgetNow) == 0 ? ""
                : "; position budget " + (budgetBefore == null ? "not set" : budgetBefore.toPlainString()) + " → " + budgetNow.toPlainString();
        audit.record("VACANCY_PO_ASSIGNED", "PurchaseOrder", li.getPurchaseOrder().getId(), li.getPurchaseOrder().getPoNumber() + " / line " + li.getLineNumber(),
                "vacancy " + v.getCode() + " " + v.getRole() + " (" + v.getProject().getName() + ") now on this PO" + budgetNote);
        if (hiredWithoutPo != null) {
            PurchaseOrder po = li.getPurchaseOrder();
            java.time.LocalDate from = ProRata.max(startedWithoutPo, po.getStartDate());
            if (from.isAfter(po.getEndDate()))
                throw ApiException.rule("PO ends before the person started.", Map.of("lineItemId", "PO " + po.getPoNumber() + " ends " + po.getEndDate()
                        + ", before " + hiredWithoutPo.getFullName() + " started (" + startedWithoutPo + ")."));
            PoAssignment a = new PoAssignment(hiredWithoutPo, li, from, v.getMonthlyRate());
            a.setProject(v.getProject());
            assignments.save(a);
            if (startedWithoutPo != null && startedWithoutPo.isBefore(from)) v.keepWaiting(startedWithoutPo, temporary);   // no PO covers those days
            if (hiredWithoutPo.getPositionBudget() == null) hiredWithoutPo.setPositionBudget(v.getPositionBudget());
            String who = hiredWithoutPo.getEmployeeId() + " " + hiredWithoutPo.getFullName();
            audit.record("EMPLOYEE_ASSIGNED", "PurchaseOrder", po.getId(), po.getPoNumber() + " / line " + li.getLineNumber(),
                    who + " billed from " + from + " (hired without a PO into vacancy " + v.getCode() + ")");
            audit.record("EMPLOYEE_TRANSFERRED", "Employee", hiredWithoutPo.getId(), hiredWithoutPo.getEmployeeId(),
                    "PO arrived: → " + po.getPoNumber() + " / line " + li.getLineNumber() + " from " + from + " (vacancy " + v.getCode() + ")" + priceNote);
        }
        return DtoMapper.vacancy(v, clock.today());
    }

    /** A second open vacancy on the same PO line needs the user's confirmation (409 with field "duplicateVacancy" otherwise). */
    public void checkDuplicateVacancy(PoLineItem li, Boolean allowed) {
        if (Boolean.TRUE.equals(allowed)) return;
        List<VacantPosition> open = vacancies.findByLineItemId(li.getId()).stream().filter(v -> v.getStatus().isLive()).toList();
        if (open.isEmpty()) return;
        String list = open.stream().map(v -> "" + v.getCode() + (v.getVacatedBy() != null ? " (replacing " + v.getVacatedBy().getEmployeeId()
                + " " + v.getVacatedBy().getFullName() + ")" : " (" + v.getRole() + ")")).collect(Collectors.joining(", "));
        throw ApiException.conflict("This PO line already has an open vacancy.", Map.of("duplicateVacancy",
                "PO " + li.getPurchaseOrder().getPoNumber() + " line " + li.getLineNumber() + " already has open vacancy " + list
                        + ". Open another one for the same line?"));
    }

    /** Who holds a PO line now (people on it and open vacancies). */
    @Transactional(readOnly = true)
    public com.poms.web.dto.PoDtos.LineOccupancy lineOccupancy(Long lineItemId) {
        PoLineItem li = findLineItem(lineItemId);
        List<VacantPosition> all = vacancies.findByLineItemId(li.getId());
        List<com.poms.web.dto.PoDtos.LineOccupant> people = new ArrayList<>();
        for (PoAssignment a : assignments.findByLineItemIdAndActiveTrue(li.getId())) {
            Employee e = a.getEmployee();
            List<VacantPosition> mine = vacancies.findByVacatedById(e.getId());
            Long openId = mine.stream().filter(v -> v.getStatus().isLive()).map(VacantPosition::getId).findFirst().orElse(null);
            String replacedBy = mine.stream().filter(v -> v.getStatus() == VacancyStatus.FILLED && v.getFilledBy() != null)
                    .map(v -> v.getFilledBy().getEmployeeId() + " " + v.getFilledBy().getFullName()).findFirst().orElse(null);
            people.add(new com.poms.web.dto.PoDtos.LineOccupant(e.getId(), e.getEmployeeId(), e.getFullName(), e.getStatus().name(),
                    a.getStartDate(), e.getLastWorkingDay(), e.getReplacementRequested(), openId, replacedBy, e.getRole(), e.getSeniority()));
        }
        List<com.poms.web.dto.PoDtos.LineVacancy> open = all.stream().filter(v -> v.getStatus().isLive())
                .map(v -> new com.poms.web.dto.PoDtos.LineVacancy(v.getId(), v.getRole(),
                        v.getVacatedBy() == null ? null : v.getVacatedBy().getEmployeeId(),
                        v.getVacatedBy() == null ? null : v.getVacatedBy().getFullName(), v.getAvailableFrom())).toList();
        return new com.poms.web.dto.PoDtos.LineOccupancy(li.getId(), li.getPurchaseOrder().getPoNumber(), li.getLineNumber(), li.getDescription(),
                slots(li.getHeadcount()), available(li, slotUsage()), people, open);
    }

    /** A line on an active PO with a free slot. */
    private PoLineItem usableLine(Long lineItemId, String field) {
        PoLineItem li = findLineItem(lineItemId);
        PurchaseOrder po = li.getPurchaseOrder();
        if (po.getStatus() != PoStatus.ACTIVE)
            throw ApiException.rule("PO " + po.getPoNumber() + " is closed.", Map.of(field, "Pick a line on an active PO."));
        if (available(li, slotUsage()) <= 0)
            throw ApiException.rule("No free slot on this line.", Map.of(field, "Line " + li.getLineNumber() + " of PO " + po.getPoNumber()
                    + " is full (people and open vacancies). Raise its headcount or pick another line."));
        return li;
    }

    /** Everything a new hire can be allocated to: free slots on active POs and open vacancies. */
    @Transactional(readOnly = true)
    public List<AllocationOption> allocationOptions() { return allocationOptions(false, false); }

    /**
     * includeFull: also list full lines (availableSlots 0) - a new hire there can only replace someone on the line.
     * forHistory: every line of every PO, closed ones too - for someone entered after they already left.
     */
    @Transactional(readOnly = true)
    public List<AllocationOption> allocationOptions(boolean includeFull, boolean forHistory) { return allocationOptions(includeFull, forHistory, false); }

    @Transactional(readOnly = true)
    public List<AllocationOption> allocationOptions(boolean includeFull, boolean forHistory, boolean withoutPo) {
        List<AllocationOption> out = allocationOptionsWithPo(includeFull, forHistory);
        // positions waiting for their PO: only for people allowed to onboard before the PO arrives
        if (withoutPo && !forHistory && com.poms.security.Access.can(Permission.HIRE_WITHOUT_PO)) {
            out = new ArrayList<>(out);
            for (VacantPosition v : vacancies.findAllWithDetails()) {
                if (v.getStatus() != VacancyStatus.OPEN || v.hasPo()) continue;
                Project p = v.effectiveProject();
                out.add(new AllocationOption("VACANCY", null, v.getId(), null, p == null ? null : p.getName(), null, null,
                        v.getMonthlyRate(), 1, v.getVacatedBy() == null ? null : v.getVacatedBy().getEmployeeId(), v.getAvailableFrom(), null,
                        budgetIfSeen(v.getPositionBudget()), v.getRole(), v.getTeam(), takenRole(v), takenSeniority(v)));
            }
        }
        return out;
    }

    private List<AllocationOption> allocationOptionsWithPo(boolean includeFull, boolean forHistory) {
        if (forHistory) {
            List<AllocationOption> all = new ArrayList<>();
            Map<Long, SlotUsage> usage = slotUsage();
            for (PurchaseOrder po : orders.findAllWithDetails())
                for (PoLineItem li : po.getLineItems())
                    all.add(new AllocationOption("LINE_ITEM", li.getId(), null, po.getPoNumber(), po.getProject().getName(), li.getLineNumber(),
                            li.getDescription(), li.getMonthlyRate(), available(li, usage), null, null, po.getCurrency(), budgetIfSeen(li.getPositionBudget()),
                            li.getDescription() + switch (po.displayStatus(clock.today())) { case "ACTIVE" -> ""; case "ENDED" -> " (PO ended)"; default -> " (PO closed)"; }, null, null, null));
            return all;
        }
        Map<Long, SlotUsage> usage = slotUsage();
        List<AllocationOption> out = new ArrayList<>();
        Map<Long, BigDecimal> peopleBudget = budgetOfPeopleByLine();
        for (VacantPosition v : vacancies.findAllWithDetails()) {
            if (v.getStatus() != VacancyStatus.OPEN || !v.hasPo()) continue; // no PO yet: nothing to bill a hire to
            PoLineItem li = v.getLineItem();
            PurchaseOrder po = li.getPurchaseOrder();
            out.add(new AllocationOption("VACANCY", li.getId(), v.getId(), po.getPoNumber(), v.effectiveProject().getName(),
                    li.getLineNumber(), li.getDescription(), v.getMonthlyRate(), 1,
                    v.getVacatedBy() == null ? null : v.getVacatedBy().getEmployeeId(), v.getAvailableFrom(), po.getCurrency(),
                    budgetIfSeen(firstSet(v.getPositionBudget(), li.getPositionBudget(),
                            v.getVacatedBy() == null ? null : v.getVacatedBy().getPositionBudget(), peopleBudget.get(li.getId()))),
                    v.getRole() != null && !v.getRole().isBlank() ? v.getRole() : li.getDescription(), v.getTeam(), takenRole(v), takenSeniority(v)));
        }
        for (PurchaseOrder po : orders.findAllWithDetails()) {
            if (po.getStatus() != PoStatus.ACTIVE) continue;
            for (PoLineItem li : po.getLineItems()) {
                long free = available(li, usage);
                if (free > 0 || (includeFull && assignments.countByLineItemIdAndActiveTrue(li.getId()) > 0)) out.add(new AllocationOption("LINE_ITEM", li.getId(), null, po.getPoNumber(),
                        po.getProject().getName(), li.getLineNumber(), li.getDescription(), li.getMonthlyRate(),
                        free, null, null, po.getCurrency(), budgetIfSeen(firstSet(li.getPositionBudget(), peopleBudget.get(li.getId()))), li.getDescription(), null, null, null));
            }
        }
        return out;
    }

    /** First non-null value. */
    private static BigDecimal firstSet(BigDecimal... values) {
        for (BigDecimal b : values) if (b != null) return b;
        return null;
    }

    /**
     * The position budget most of the people now on each line have (ties: the higher one), used to pre-fill a
     * hire or a re-allocation onto a line that has no budget of its own.
     */
    private Map<Long, BigDecimal> budgetOfPeopleByLine() {
        Map<Long, Map<BigDecimal, Integer>> counts = new HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails())
            if (a.isActive() && a.getEmployee().getPositionBudget() != null)
                counts.computeIfAbsent(a.getLineItem().getId(), k -> new TreeMap<>(Comparator.reverseOrder()))
                        .merge(a.getEmployee().getPositionBudget().stripTrailingZeros(), 1, Integer::sum);
        Map<Long, BigDecimal> out = new HashMap<>();
        counts.forEach((line, m) -> out.put(line, m.entrySet().stream().max(Map.Entry.comparingByValue()).map(Map.Entry::getKey).orElse(null)));
        return out;
    }

    PoLineItem findLineItem(Long id) {
        return lineItems.findById(id).orElseThrow(() -> ApiException.rule("PO line item not found.",
                Map.of("lineItemId", "Selected PO line item does not exist.")));
    }

    private PurchaseOrder find(Long id) {
        return orders.findById(id).orElseThrow(() -> ApiException.notFound("Purchase order " + id + " not found."));
    }

    private static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }

    /** Line budget (its share of the PO value / subtotal) = line monthly rate x headcount x PO months. */
    static BigDecimal lineBudget(BigDecimal rate, BigDecimal headcount, long months) {
        return rate.multiply(units(headcount, months)).setScale(2, java.math.RoundingMode.HALF_UP);
    }

    /** Billable units on a line = headcount x months (= the PO Qty). Rounded to 3 decimals so a headcount typed as
     *  Qty / months (e.g. 21 / 9 = 2.333333) gives back exactly the PO Qty (21) and the PO line subtotal. */
    static BigDecimal units(BigDecimal headcount, long months) {
        return headcount.multiply(BigDecimal.valueOf(months)).setScale(3, java.math.RoundingMode.HALF_UP);
    }

    /** People slots on a line: a fractional headcount still needs a whole person (2.33 -> 3 slots). */
    public static long slots(BigDecimal headcount) {
        return headcount.setScale(0, java.math.RoundingMode.CEILING).longValueExact();
    }

    static String hc(BigDecimal headcount) {
        return headcount.setScale(2, java.math.RoundingMode.HALF_UP).stripTrailingZeros().toPlainString();
    }

    static long poMonths(PurchaseOrder po) {
        return Math.max(1, ChronoUnit.MONTHS.between(po.getStartDate().withDayOfMonth(1), po.getEndDate().withDayOfMonth(1)) + 1);
    }

    private static PoLineItem newLine(LineItemRequest li, long months) {
        BigDecimal allocated = lineBudget(li.monthlyRate(), li.headcount(), months);
        PoLineItem out = new PoLineItem(li.lineNumber().trim(), li.description().trim(), li.monthlyRate(), li.headcount().setScale(6, java.math.RoundingMode.HALF_UP), allocated);
        out.setPositionBudget(li.positionBudget());
        return out;
    }

    /** Projects (other than the PO's own) whose people or vacancies are on each PO: poId -> (projectId -> name). */
    private Map<Long, Map<Long, String>> sharedProjects() {
        Map<Long, Map<Long, String>> out = new HashMap<>();
        for (PoAssignment a : assignments.findAllWithDetails()) {
            PurchaseOrder po = a.getLineItem().getPurchaseOrder();
            if (a.getProject() != null && !a.getProject().getId().equals(po.getProject().getId()))
                out.computeIfAbsent(po.getId(), k -> new TreeMap<>()).put(a.getProject().getId(), a.getProject().getName());
        }
        for (VacantPosition v : vacancies.findAllWithDetails()) {
            if (!v.hasPo()) continue;
            PurchaseOrder po = v.getLineItem().getPurchaseOrder();
            if (v.getProject() != null && !v.getProject().getId().equals(po.getProject().getId()))
                out.computeIfAbsent(po.getId(), k -> new TreeMap<>()).put(v.getProject().getId(), v.getProject().getName());
        }
        return out;
    }

    private PurchaseOrderDto toDto(PurchaseOrder po, Map<Long, SlotUsage> usage) {
        return toDto(po, usage, sharedProjects());
    }

    private PurchaseOrderDto toDto(PurchaseOrder po, Map<Long, SlotUsage> usage, Map<Long, Map<Long, String>> shared) {
        Map<Long, String> sh = shared.getOrDefault(po.getId(), Map.of());
        List<LineItemDto> lines = po.getLineItems().stream().map(li -> {
            SlotUsage u = usage.getOrDefault(li.getId(), new SlotUsage(0, 0, 0));
            return new LineItemDto(li.getId(), li.getLineNumber(), li.getDescription(), li.getMonthlyRate(), li.getHeadcount(),
                    li.getAllocatedAmount(), u.active(), u.openVacancies(), available(li, usage), budgetIfSeen(li.getPositionBudget()));
        }).toList();
        return new PurchaseOrderDto(po.getId(), po.getPoNumber(), po.getProject().getId(), po.getProject().getName(),
                po.getStartDate(), po.getEndDate(), po.getCurrency(), po.displayStatus(clock.today()), po.getTotalValue(), lines,
                new ArrayList<>(sh.keySet()), new ArrayList<>(sh.values()), po.getSpocName(), po.getSpocEmail(),
                po.getProject().getClient() == null ? null : po.getProject().getClient().getId(), po.getProject().getClientName());
    }

    /**
     * A PO can move to another client's project only while nobody and no position on it is tied to a project of its
     * current client (else that client would end up with people on another client's PO).
     */
    private void refuseClientMove(PurchaseOrder po, Project target) {
        long tied = assignments.findAllWithDetails().stream().filter(a -> a.isActive() && a.getLineItem().getPurchaseOrder().getId().equals(po.getId())
                && a.getProject() != null && !ClientService.sameClient(a.getProject(), target)).count()
                + vacancies.findAllWithDetails().stream().filter(v -> v.getStatus().isLive() && v.hasPo() && v.getLineItem().getPurchaseOrder().getId().equals(po.getId())
                && v.getProject() != null && !ClientService.sameClient(v.getProject(), target)).count();
        if (tied > 0) {
            String msg = tied + " person/position on " + po.getPoNumber() + " belong to projects of " + Objects.toString(po.getProject().getClientName(), "its current client")
                    + ". A PO can only move to another client's project once nobody of its current client is on it.";
            throw ApiException.rule(msg, Map.of("projectId", msg));
        }
    }

    /** The role a hire into this vacancy takes over: the vacancy's own, else that of the person who left it. */
    private static String takenRole(VacantPosition v) {
        if (v.getRole() != null && !v.getRole().isBlank()) return v.getRole();
        return v.getVacatedBy() == null ? null : v.getVacatedBy().getRole();
    }

    /** The level a hire into this vacancy comes in at. */
    private static String takenSeniority(VacantPosition v) { return v.level(); }

}
