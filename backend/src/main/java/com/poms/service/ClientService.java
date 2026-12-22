package com.poms.service;

import com.poms.common.ApiException;
import com.poms.domain.Client;
import com.poms.domain.ClientLogo;
import com.poms.domain.PoStatus;
import com.poms.domain.Project;
import com.poms.domain.PurchaseOrder;
import com.poms.repository.ClientLogoRepository;
import com.poms.repository.ClientRepository;
import com.poms.repository.ProjectRepository;
import com.poms.repository.PurchaseOrderRepository;
import com.poms.security.ClientVisibility;
import com.poms.web.dto.ClientDtos.ClientAccess;
import com.poms.web.dto.ClientDtos.ClientDto;
import com.poms.web.dto.ClientDtos.ClientRequest;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.*;
import java.util.stream.Collectors;

/** Clients and the projects under them. */
@Service
public class ClientService {

    private final ClientRepository clients;
    private final ProjectRepository projects;
    private final PurchaseOrderRepository orders;
    private final AuditService audit;
    private final ClientLogoRepository logos;
    @org.springframework.beans.factory.annotation.Autowired private ClientVisibility visibility;
    @org.springframework.beans.factory.annotation.Autowired private com.poms.repository.AppUserRepository users;
    @org.springframework.beans.factory.annotation.Autowired private com.poms.repository.AppRoleRepository roles;
    @org.springframework.beans.factory.annotation.Autowired private org.springframework.jdbc.core.JdbcTemplate jdbc;

    public ClientService(ClientRepository clients, ProjectRepository projects, PurchaseOrderRepository orders, AuditService audit, ClientLogoRepository logos) {
        this.logos = logos; this.clients = clients; this.projects = projects; this.orders = orders; this.audit = audit;
    }

    @Transactional(readOnly = true)
    public List<ClientDto> list() {
        List<Project> all = projects.findAll();
        List<PurchaseOrder> pos = orders.findAll();
        return clients.findAll().stream()
                .sorted(Comparator.comparing(Client::getName, String.CASE_INSENSITIVE_ORDER))
                .map(c -> toDto(c, all, pos)).toList();
    }

    @Transactional(readOnly = true)
    public ClientDto get(Long id) { return toDto(find(id), projects.findAll(), orders.findAll()); }

    @Transactional
    public ClientDto create(ClientRequest req) {
        String name = req.name().trim();
        if (clients.findByNameNormalized(Client.normalize(name)).isPresent())
            throw ApiException.conflict("Client already exists.", Map.of("name", "A client called " + name + " already exists."));
        Client c = new Client(name);
        apply(c, req);
        c = clients.save(c);
        audit.record("CLIENT_CREATED", "Client", c.getId(), c.getName(), "");
        return toDto(c, List.of(), List.of());
    }

    @Transactional
    public ClientDto update(Long id, ClientRequest req) {
        Client c = find(id);
        String name = req.name().trim();
        clients.findByNameNormalized(Client.normalize(name)).filter(o -> !o.getId().equals(id)).ifPresent(o -> {
            throw ApiException.conflict("Client already exists.", Map.of("name", "Another client is already called " + name + "."));
        });
        List<String> changes = new ArrayList<>();
        if (!c.getName().equals(name)) changes.add("renamed from " + c.getName());
        if (!Objects.equals(c.getCode(), blankToNull(req.code()))) changes.add("code " + dash(c.getCode()) + " → " + dash(blankToNull(req.code())));
        if (!Objects.equals(c.getDefaultCurrency(), currency(req.defaultCurrency())))
            changes.add("currency " + dash(c.getDefaultCurrency()) + " → " + dash(currency(req.defaultCurrency())));
        if (!Objects.equals(c.getColor(), blankToNull(req.color()))) changes.add("colour changed");
        if (!Objects.equals(c.getNotes(), blankToNull(req.notes()))) changes.add("notes updated");
        c.setName(name);
        apply(c, req);
        // keep the old free-text copy on its projects in step with the new name
        for (Project p : projects.findAll()) if (p.getClient() != null && p.getClient().getId().equals(id)) p.setClient(c);
        audit.record("CLIENT_UPDATED", "Client", id, name, changes.isEmpty() ? "no changes" : String.join("; ", changes));
        return get(id);
    }

    @Transactional(readOnly = true)
    public ClientAccess access(Long id) {
        return new ClientAccess(find(id).isRestricted(), jdbc.queryForList("SELECT user_id FROM client_viewers WHERE client_id = ? ORDER BY user_id", Long.class, id),
                jdbc.queryForList("SELECT role_id FROM client_viewer_roles WHERE client_id = ? ORDER BY role_id", Long.class, id));
    }

    @Transactional(readOnly = true)
    public com.poms.web.dto.ClientDtos.ClientAccessChoices accessChoices() {
        Map<Long, Long> members = new HashMap<>();
        for (com.poms.domain.AppUser u : users.findAll()) if (u.isEnabled() && u.getAppRole() != null) members.merge(u.getAppRole().getId(), 1L, Long::sum);
        List<com.poms.web.dto.ClientDtos.ClientAccessRole> choices = roles.findAllByOrderByIdAsc().stream().filter(r -> !r.isAdministrator() && !r.getPermissionSet().contains(com.poms.domain.Permission.ADMIN))
                .map(r -> new com.poms.web.dto.ClientDtos.ClientAccessRole(r.getId(), r.getName(), members.getOrDefault(r.getId(), 0L))).toList();
        return new com.poms.web.dto.ClientDtos.ClientAccessChoices(users.findAllByOrderByUsernameAsc().stream().filter(u -> !u.has(com.poms.domain.Permission.ADMIN))
                .map(u -> new com.poms.web.dto.ClientDtos.ClientAccessUser(u.getId(), u.getFullName(), u.getTitle(), UserService.dto(u).roleLabel(), u.isEnabled(),
                        u.getAppRole() == null ? null : u.getAppRole().getId()))
                .sorted(Comparator.comparing(com.poms.web.dto.ClientDtos.ClientAccessUser::fullName, String.CASE_INSENSITIVE_ORDER)).toList(), choices);
    }

    /** Restricted with nobody chosen = administrators only; the list is kept only while restricted. */
    @Transactional
    public ClientAccess setAccess(Long id, ClientAccess req) {
        Client c = find(id);
        ClientAccess before = access(id);
        Set<Long> chosen = new TreeSet<>(Boolean.TRUE.equals(req.restricted()) && req.userIds() != null ? req.userIds() : List.of());
        Map<Long, String> names = new HashMap<>();
        jdbc.query("SELECT id, full_name FROM app_users", rs -> { names.put(rs.getLong(1), rs.getString(2)); });
        Set<Long> chosenRoles = new TreeSet<>(!Boolean.TRUE.equals(req.restricted()) ? List.of() : req.roleIds() == null ? before.roleIds() : req.roleIds());
        Map<Long, String> roleNames = new HashMap<>();
        jdbc.query("SELECT id, name FROM roles", rs -> { roleNames.put(rs.getLong(1), rs.getString(2)); });
        if (!roleNames.keySet().containsAll(chosenRoles)) throw ApiException.rule("One of the chosen roles no longer exists. Reload and try again.");
        // someone who isn't an administrator stays on the list themselves, unless their role is on it: they can't lock themselves out
        if (Boolean.TRUE.equals(req.restricted()) && !com.poms.security.Access.can(com.poms.domain.Permission.ADMIN))
            users.findByUsername(AuditService.currentUser()).filter(me -> me.getAppRole() == null || !chosenRoles.contains(me.getAppRole().getId()))
                    .ifPresent(me -> chosen.add(me.getId()));
        if (!names.keySet().containsAll(chosen)) throw ApiException.rule("One of the chosen users no longer exists. Reload and try again.");
        c.setRestricted(req.restricted());
        clients.saveAndFlush(c);
        jdbc.update("DELETE FROM client_viewers WHERE client_id = ?", id);
        for (Long u : chosen) jdbc.update("INSERT INTO client_viewers (client_id, user_id) VALUES (?, ?)", id, u);
        jdbc.update("DELETE FROM client_viewer_roles WHERE client_id = ?", id);
        for (Long r : chosenRoles) jdbc.update("INSERT INTO client_viewer_roles (client_id, role_id) VALUES (?, ?)", id, r);
        List<String> who = new ArrayList<>(chosenRoles.stream().map(r -> "the role " + roleNames.get(r)).sorted().toList());
        who.addAll(chosen.stream().map(names::get).sorted().toList());
        if (before.restricted() != c.isRestricted() || !new TreeSet<>(before.userIds()).equals(chosen) || !new TreeSet<>(before.roleIds()).equals(chosenRoles))
            audit.record("CLIENT_ACCESS_CHANGED", "Client", id, c.getName(), !c.isRestricted() ? "visible to everyone"
                    : who.isEmpty() ? "visible to administrators only" : "visible to administrators and " + String.join(", ", who));
        return access(id);
    }

    /** Sets or replaces the client's logo (PNG, JPEG or GIF). */
    @Transactional
    public ClientDto setLogo(Long id, byte[] upload) {
        Client c = find(id);
        ProfileImages.Encoded e = ProfileImages.logo(upload);
        boolean had = c.getLogoId() != null;
        logos.deleteByClientId(id);
        c.setLogoId(logos.save(new ClientLogo(id, e.contentType(), e.bytes())).getId());
        audit.record("CLIENT_UPDATED", "Client", id, c.getName(), had ? "logo changed" : "logo added");
        return get(id);
    }

    @Transactional
    public ClientDto removeLogo(Long id) {
        Client c = find(id);
        if (c.getLogoId() != null) {
            logos.deleteByClientId(id);
            c.setLogoId(null);
            audit.record("CLIENT_UPDATED", "Client", id, c.getName(), "logo removed");
        }
        return get(id);
    }

    @Transactional(readOnly = true)
    public ClientLogo logo(Long id) {
        Long logoId = find(id).getLogoId();
        if (logoId == null) throw ApiException.notFound("This client has no logo.");
        return logos.findById(logoId).orElseThrow(() -> ApiException.notFound("This client has no logo."));
    }

    /** A client can only be deleted once it has no projects. */
    @Transactional
    public void delete(Long id) {
        Client c = find(id);
        long n = projects.findAll().stream().filter(p -> p.getClient() != null && p.getClient().getId().equals(id)).count();
        if (n > 0) throw ApiException.rule(c.getName() + " still has " + n + " project(s). Delete them or move them to another client first.");
        clients.delete(c);
        audit.record("CLIENT_DELETED", "Client", id, c.getName(), "");
    }

    /**
     * The client a project is saved under: the one picked (clientId), else the one with that name - created if it is new
     * (the Excel import and older callers send only a name) - else none.
     */
    @Transactional
    public Client resolve(Long clientId, String name) {
        if (clientId != null) return find(clientId);
        if (name == null || name.isBlank()) return null;
        // commas separate several clients in filters, so they never go into a name
        String clean = name.replace(',', ' ').replaceAll("\\s+", " ").trim();
        if (clean.isEmpty()) return null;
        Optional<Client> known = clients.findByNameNormalized(Client.normalize(clean));
        if (known.isPresent() && !visibility.seesClient(known.get().getId()))
            throw ApiException.rule("Client not available.", Map.of("clientName", "You don't have access to a client with this name. Ask an administrator."));
        return known.orElseGet(() -> {
            Client c = clients.save(new Client(clean.length() > 150 ? clean.substring(0, 150) : clean));
            audit.record("CLIENT_CREATED", "Client", c.getId(), c.getName(), "added with a project");
            return c;
        });
    }

    /**
     * A PO belongs to its project's client: a person or position of one client's project can't sit on another client's PO.
     * Projects without a client count as one group of their own.
     */
    public static void requireSameClient(Project project, PurchaseOrder po, String field) {
        if (project == null || po == null || sameClient(project, po)) return;
        Client a = project.getClient(), b = po.getProject().getClient();
        String msg = "PO " + po.getPoNumber() + " belongs to " + (b == null ? "no client" : b.getName()) + ", but " + project.getName() + " is "
                + (a == null ? "not under a client" : a.getName() + "'s") + ". A PO can only be used by its own client's projects.";
        throw ApiException.rule(msg, Map.of(field, msg));
    }

    public static boolean sameClient(Project project, PurchaseOrder po) { return po == null || sameClient(project, po.getProject()); }

    public static boolean sameClient(Project a, Project b) {
        if (a == null || b == null) return true;
        Long ia = a.getClient() == null ? null : a.getClient().getId(), ib = b.getClient() == null ? null : b.getClient().getId();
        return Objects.equals(ia, ib);
    }

    private Client find(Long id) { return clients.findById(id).orElseThrow(() -> ApiException.notFound("Client " + id + " not found.")); }

    private void apply(Client c, ClientRequest req) {
        c.setCode(blankToNull(req.code()) == null ? null : req.code().trim().toUpperCase(Locale.ROOT));
        c.setColor(blankToNull(req.color()));
        c.setDefaultCurrency(currency(req.defaultCurrency()));
        c.setNotes(blankToNull(req.notes()));
    }

    private ClientDto toDto(Client c, List<Project> all, List<PurchaseOrder> pos) {
        List<Project> mine = all.stream().filter(p -> p.getClient() != null && p.getClient().getId().equals(c.getId()))
                .sorted(Comparator.comparing(Project::getName, String.CASE_INSENSITIVE_ORDER)).toList();
        Set<Long> ids = mine.stream().map(Project::getId).collect(Collectors.toSet());
        List<PurchaseOrder> itsPos = pos.stream().filter(o -> ids.contains(o.getProject().getId())).toList();
        // SPOCs named on its projects or POs, one per name whatever the case
        Map<String, String> spocs = new TreeMap<>();
        mine.forEach(p -> addSpoc(spocs, p.getSpocName()));
        itsPos.forEach(o -> addSpoc(spocs, o.getSpocName()));
        return new ClientDto(c.getId(), c.getName(), c.getCode(), c.getColor(), c.getDefaultCurrency(), c.getNotes(), c.getCreatedAt(),
                mine.size(), itsPos.size(), (int) itsPos.stream().filter(o -> o.getStatus() == PoStatus.ACTIVE).count(),
                mine.stream().map(Project::getName).toList(), new ArrayList<>(spocs.values()),
                c.getLogoId() == null ? null : "/api/clients/" + c.getId() + "/logo?v=" + c.getLogoId(), c.isRestricted());
    }

    private static void addSpoc(Map<String, String> m, String name) {
        if (name != null && !name.isBlank()) m.putIfAbsent(name.trim().toLowerCase(Locale.ROOT), name.trim());
    }
    private static String currency(String s) { return blankToNull(s) == null ? null : s.trim().toUpperCase(Locale.ROOT); }
    private static String blankToNull(String s) { return s == null || s.isBlank() ? null : s.trim(); }
    private static String dash(String s) { return s == null ? "—" : s; }
}
