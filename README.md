# PO Workforce Manager

Employee, Purchase Order (PO) and Invoicing management web application.

- **Backend:** Java 21 · Spring Boot 3.5 · Spring Security · Spring Data JPA · Flyway · H2 (dev) / PostgreSQL (prod) · PDFBox + Apache POI
- **Frontend:** React 18 · Vite · Tailwind CSS (dark/light theme, brand colour from Settings) · lucide icons
- **Delivery:** one runnable jar that serves both the REST API and the UI

> **Deploying for your company?** Follow **[DEPLOYMENT.md](DEPLOYMENT.md)**. It covers the server, PostgreSQL setup, running as a service, HTTPS, backups, first-day setup and updates.

---

## 1. Quick start (Windows)

**Prerequisites:** JDK 21 or newer, and Node.js 18 or newer. Maven is **not** required; the bundled `mvnw` wrapper downloads it.

```powershell
.\build.ps1
```

```powershell
java -jar backend\target\po-management-system-1.0.0.jar
```

Open **http://localhost:8080**. On first start the app:
- creates a local H2 database in `data\`
- seeds demo data (3 projects, 3 POs, 10 employees)
- creates the first administrator, and **prints the username and a temporary password in the console**:

```
  First start: administrator account created
    username: admin
    password: ••••••••••••••
```

Sign in with those details. You'll be asked to choose your own password, then you can create other users in **Settings → Users**. To pick the first password yourself, start with `$env:ADMIN_PASSWORD="..."` set.

| URL | What |
|---|---|
| http://localhost:8080 | The application (sign-in required) |
| http://localhost:8080/swagger-ui.html | Interactive API documentation (after signing in) |
| http://localhost:8080/actuator/health | Health check for monitoring (`{"status":"UP"}`) |

### Run it in Docker and share it on the office network

The only thing you need is **Docker Desktop**. This setup runs PostgreSQL and the app in containers, and colleagues on the same network (or VPN) can use it from their browsers.

```powershell
.\docker-run.ps1 -OpenFirewall
```

The first run does the following:
- creates `.env` with a random database password. Keep this file, because the database needs that password.
- builds the app image. If Java 21 and Node are installed it builds the jar on this PC, which works behind the company proxy. Otherwise it builds everything inside Docker (`-FromSource`).
- starts both containers and waits until the app is healthy.
- with `-OpenFirewall`, allows the port in Windows Firewall for Domain/Private networks only. You'll get an administrator prompt.
- prints the addresses colleagues should open, such as `http://<this PC>:8090`, and on the very first start the `admin` username and temporary password.

| Command | What |
|---|---|
| `.\docker-run.ps1` | Back up the database, rebuild and restart (use it after `git pull` too) |
| `.\docker-run.ps1 -SkipBuild` | Restart without rebuilding |
| `.\docker-run.ps1 -Stop` | Stop both containers (data is kept in the Docker volume `poms_pgdata`) |
| `.\docker-run.ps1 -BackupOnly` | Write a database backup to `backups\` |

To use a different port, set `APP_PORT=...` in `.env`. The site is served over plain http, which is fine for an office network. Before making it reachable from outside the office, read [DEPLOYMENT.md](DEPLOYMENT.md) to add HTTPS. The PC running Docker has to stay on for colleagues to use the app.

### Development mode (hot reload)

Terminal 1, the API on :8080:
```powershell
cd backend; .\mvnw.cmd spring-boot:run
```
Terminal 2, the UI on :5173 (proxies `/api` to :8080):
```powershell
cd frontend; npm install; npm run dev
```

### Run the tests
```powershell
cd backend; .\mvnw.cmd test
```
There are 22 tests.
- **Unit tests:** pro-rata maths and normalization.
- **End-to-end API tests:**
  - duplicate detection and mandatory PO allocation
  - the resignation lifecycle, vacancy creation and cancellation
  - handover invoicing, CSV/XLSX export, dashboard filtering and resume parsing
  - edit and delete rules for POs, line items, projects and employees
  - company settings and numbering
- **Security journey with real sessions:**
  - sign-in and forced password change
  - CSRF
  - viewer/manager/admin permissions
  - live role changes, disabling users, and last-admin protection

### Configuration (environment variables)

| Env variable | Default | Purpose |
|---|---|---|
| `PORT` / `SERVER_ADDRESS` | 8080 / all | HTTP port / network interface (`127.0.0.1` behind a proxy) |
| `SPRING_PROFILES_ACTIVE` | – | `postgres` for production |
| `DB_URL` / `DB_USER` / `DB_PASSWORD` | H2 file DB | Database connection |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | `admin` / generated | First administrator (empty database only) |
| `ADMIN_RESET` | false | Recovery: re-enables `ADMIN_USERNAME` as admin with `ADMIN_PASSWORD` |
| `DEMO_LOGINS` | false | One-click demo sign-in on the login page. **Never true in production.** |
| `SEED_DEMO_DATA` | true | Seed demo data into an empty DB. **false in production.** |
| `ALLOW_DATE_SIMULATION` | true | Allows the "System Date" simulator at all. **false in production.** |
| `COOKIE_SECURE` | false | **true** when served over HTTPS |
| `SESSION_TIMEOUT` | 8h | Sign-out after inactivity |
| `LIFECYCLE_CRON` | `0 5 0 * * *` | When the daily Resigning → Resigned job runs |
| `H2_CONSOLE` | false | Enables `/h2-console` (admins only) for troubleshooting the built-in DB |
| `CORS_ORIGINS` | http://localhost:5173 | Allowed origins for a separately hosted UI |

---

## 2. Users, roles and settings

### Sign-in, roles and permissions

Everyone signed in can **view** all data. Per-user **permissions** unlock changes, and an administrator toggles them live in **Admin & Permissions**:

| Permission | Unlocks |
|---|---|
| Projects | create and edit projects |
| POs & Vacancies | create and edit POs and line items; close/reopen POs; cancel vacancies |
| Employees | onboard candidates, edit profiles, set last working days, re-allocate to another PO |
| Invoices | issue invoices |
| Delete Records | permanently delete, in the areas above that the user also holds |
| Audit Log | view the global audit log |
| Admin RBAC | users and permissions, company settings, the System Date simulator |

Role presets fill in permissions, which can then be adjusted per person:
- **Administrator:** all permissions.
- **Finance & Billing Manager:** POs & Vacancies, Invoices, Audit Log.
- **Delivery & PMO Lead:** Projects, POs & Vacancies, Employees.
- **Compliance Auditor:** Audit Log.
- **Viewer:** read-only.

Every project, PO and employee has its own **change history**, and every sign-in, edit, lifecycle transition, permission change and deletion also appears in the **Audit Log** page, which you can filter and export to CSV.

**Re-allocation dates.** When an employee is first assigned, you can set a **start date on the PO** that differs from the hire date. When they move to another PO, the **re-allocation date** closes the old PO the day before and starts the new one. Invoices for that month bill each PO only for its own days.

**Demo mode** (`DEMO_LOGINS=true`) adds one-click sign-in buttons for demo Admin, Finance, PMO and Auditor accounts. Anyone who can open the site could then sign in as admin, so **never enable it in production**.

The server enforces these rules; the UI hides buttons a user can't use.
- New users and password resets get a **temporary password**, which must be changed at the next sign-in.
- After 5 wrong passwords, the username is locked for 15 minutes.
- Disabling a user signs them out immediately.
- A role change applies on the user's next click.

### Settings (administrators)

| Tab | What you can customise |
|---|---|
| Company | Name (sidebar, sign-in page, browser tab, invoices), address/tax header for invoices, logo, brand colour (9 palettes; the whole UI re-colours) |
| Regional & numbering | Default currency for new POs, number/date format (en-US, en-GB, en-IN, en-AE, ar-EG, de-DE, fr-FR, es-ES), Employee ID prefix, invoice number prefix, invoice footer (payment terms, bank details) |
| Access & system | Allow managers to delete; turn the System Date simulator on or off |
| Users | Add users, change roles, disable, reset passwords, delete |
| Activity log | Who did what and when: sign-ins, onboarding, LWDs, transfers, PO edits, invoices, deletions, setting and user changes |

Each user can also switch dark/light mode (remembered per browser) and change their own password from the user menu.

### Editing and deleting

| Record | Edit | Delete (admin, or manager if allowed) | Instead of deleting |
|---|---|---|---|
| Employee | Profile details, PO transfer | Only if not on an issued invoice (mistaken entries). A vacancy they filled is re-opened, and their email/phone/ID become reusable. | Set a last working day |
| Purchase order | Number, project, period, currency; **Close / Reopen** | Only if never staffed and never invoiced | Close the PO |
| Line item | Number, role, rate (optionally applied to current staff), headcount (not below taken slots), budget | Only if never staffed, and not the PO's last line | Lower headcount / close PO |
| Project | Name, client, description | Only without POs | Rename |
| Issued invoice | (immutable) | Yes, for invoices issued by mistake; numbers are never reused | — |
| Vacancy | — | Cancel | — |

Every delete asks you to type the record's ID or number, and is recorded in the activity log.

### Importing the HR Excel sheet (Admin & Permissions > Data import)

Upload the tracking sheet (one row per position), click **Preview**, check the counts and the
"Things to check" list, then **Replace all data** (type `REPLACE`). Projects, POs, line items,
employees, vacancies and issued invoices are replaced; users, settings and the audit log are kept.
Back up the database first (for the built-in H2 database: copy `data/poms.mv.db` while the app is stopped).

| Sheet column | Becomes |
|---|---|
| HR Code | Employee ID (no code → temporary `NEW-<J-ID>`, editable later) |
| Full Name / Short Name | Name / short name |
| Status | Joined, Promoted → Hired · NP → Hired, joins on the hired date · Resigning / Resigned → with LWD · Vacant, On Hold, Offer Hold → open vacancy · Closed → cancelled vacancy |
| PO, Line No., Line Item, Unit Price | PO line item (unit price = monthly billing rate; each person keeps their own price) |
| Project | The PO's project (the most common value on that PO; other values are kept in the employee's notes) |
| Expected Salary | Current salary |
| Position Budget | Position budget (paid after our margin); margins are shown on the profile |
| Phone Number, Email Address | Contact details (a lost leading 0 on Egyptian mobiles is restored) |
| Title, Team, Recruiter, Notice Period, Resignation Reason, Last Working Day, Resigned On, Comment, Replacing | Matching employee fields / notes; "Replacing" links a vacancy to the leaver |

The sheet has no PO dates: PO start = earliest start on the PO, PO end = the date chosen on the import screen,
and each line's budget = unit price × headcount × months in that period. Adjust them on the Purchase Orders page.

### Closed or ending POs (bell in the top bar)

The bell counts people and open vacancies still on a PO that is **closed**, has **passed its end date**, or
**ends within 30 days**. Closing a PO that still has people opens the same list straight away. For each person:
**Re-allocate** (pop-up below) or **Set last working day**; open vacancies on a closed PO can be cancelled.

### Dashboard filters

PO numbers, projects and status are multi-select (any selected value matches). The revenue card always opens
on the current month (pick another month if needed) and is recalculated for the filters. **Save filter** stores
the current filters under a name (per user); pick it again from **Saved filters**.

### One-time rewards

On an employee profile, **One-time rewards → Add reward** asks for the amount, the invoice month, the PO number
and the PO line item it is billed against (plus an optional reference number and note). The reward is added once,
as its own line, to that month's invoice (preview, issued invoice, PDF, Excel, CSV) and to the dashboard revenue.
It can be removed until an issued invoice contains it. The **Rewards** page lists every reward; a row opens
the person's profile and history.

### Annual salary increase (administrators)

**Employees → Annual increase** (under Add candidate). Upload a sheet with **HR Code** and **Increase %** columns
(10, 10% or a percent-formatted 0.1), pick the exact **effective date** (day / month / year), preview each person's
current and new salary (unknown codes, duplicates, resigned people and missing salaries are skipped and listed),
then apply. A date in the future schedules the increase; the daily job applies it on that date. Scheduled
increases can be cancelled (one person or a whole import) under **Scheduled & applied**; each profile lists its
increases.

### Line-item utilization

Each PO line shows its own utilization bar and %, and **Who used this line** lists every person billed on it
(current and past): their dates, amount used so far, amount still to come and share of the line's use (what they used as a % of the line's budget: 0% until
something is billed; the shares add up to the line's utilization).

### Project SPOC

Each PO can have a SPOC (client single point of contact), set on New PO / Edit PO, or for many POs at once on
the **Project SPOC** page (tick a whole project, e.g. all CBU POs). Filter by SPOC on the dashboard (multi-select)
and on the Purchase Orders page.

**SPOC profiles:** click a SPOC's name (on the Project SPOC page or on a PO card) to open their profile. It shows their
details (email, phone, job title, company / department, notes) and every PO they are assigned to, with active / closed
tabs and search. Click a PO to open it. **Create profile** adds the details for a SPOC who so far is only a name on
POs. **New SPOC profile** adds someone before they have POs. A profile is linked to POs by the SPOC name (case-insensitive).
Renaming a profile renames the SPOC on its POs, and its email is copied to them, both recorded in the PO history.
Deleting a profile keeps the SPOC name on the POs. Viewing needs the *Project SPOC* section. Creating and editing need
*POs & Vacancies*, and deleting also needs *Delete Records*.

### Re-allocating an employee

**Re-allocate** (employee list or profile) opens a pop-up: 1) same or different project, 2) PO number,
3) position on that PO (free slot or open vacancy), 4) re-allocation start date. Optionally set the new
position budget, a reason, and open a backfill vacancy on the position being left. The old PO is billed
up to the day before; the new one from the start date.

---

## 3. How the 5 modules map to the database

```
projects ─┐
          └─< purchase_orders ─< po_line_items ─< po_assignments >─ employees
                                      │                                │
                                      └──────< vacant_positions >──────┘ (vacated_by / filled_by)
invoices ─< invoice_lines     system_settings (company settings)
app_users (sign-in, roles)    audit_log (activity log)
```

| Table | Role |
|---|---|
| `employees` | `employee_id` (business key, e.g. EMP-1001), plus `email_normalized` and `phone_normalized`, each with a **UNIQUE** index. Status is `HIRED`, `RESIGNING` or `RESIGNED`, plus `last_working_day`. |
| `po_line_items` | A billable slot definition: line #, role, **monthly rate**, **headcount**, budget allocation. The PO's total value is the sum of its line allocations. |
| `po_assignments` | Employee ↔ line item with a date range and a billing-rate snapshot. The **active** row is the *Current PO*; closed rows form the read-only **PO History Log** (end reason `RESIGNED` or `TRANSFERRED`). |
| `vacant_positions` | Created by the "replacement required?" workflow. It keeps the same line item and rate, and stays `OPEN` until a new hire fills it (`FILLED`). It can also be `CANCELLED`. |
| `invoices` / `invoice_lines` | An immutable snapshot of an issued monthly invoice, numbered `<prefix>YYYYMM-###`. |
| `app_users` | Sign-in accounts: username, BCrypt password hash, role, enabled, must-change-password, last sign-in. |
| `audit_log` | The activity log. |
| `system_settings` | Key/value company settings. |

Fields and tables I added beyond the original brief:
- the normalized email and phone columns
- `po_assignments`, for PO history
- `vacant_positions`
- `headcount` and `allocated_amount` on line items
- `replacement_requested` on employees
- saved invoices
- users, the activity log and settings

The schema is created and upgraded automatically by Flyway (`backend/src/main/resources/db/migration`).

### Module A: Onboarding (Add Candidate / Resume Upload)
- **Unique Employee ID:** auto-generated (`<prefix>XXXX`, next free number; the prefix is set in Settings) or entered manually and checked live.
- **Zero duplicates:**
  - Emails are trimmed and lower-cased.
  - Phones are reduced to digits (a leading `+` is kept, and `00` becomes `+`).
  - Checks run while you type and right after a resume is parsed, and the conflicting employee is named.
  - Uniqueness covers **all** statuses, including Resigned.
  - The DB UNIQUE indexes are the final safeguard.
- **Resume parser** (`POST /api/resumes/parse`):
  - Reads PDF (PDFBox), DOCX (POI) and TXT.
  - Extracts name, email, phone, role, years of experience and skills.
  - Runs entirely on your server, with no third-party AI.
- **Mandatory PO allocation:** you must pick a line item with a free slot, or an open vacancy. Otherwise the server returns 422 and the form blocks submission.

### Module B: Directory and profile
Searchable directory, plus a profile page showing the current active PO and the PO history log. "Change PO" transfers an employee and records the history row.

### Module C: Resignation lifecycle
- Saving an LWD sets the status to **Resigning** and always asks *"Do you require a replacement for this position?"*
  - **Yes** creates a vacancy on the same PO, line and rate.
  - **No** releases the slot after the LWD.
- The **daily job** moves people to **Resigned** once today is after their LWD, and closes their assignment on the LWD. It runs on its schedule (cron), at startup, and lazily on the first API call of each day.
- Removing the LWD returns the employee to Hired and cancels their open vacancy.
- The **System Date** control (administrators, when enabled in Settings) shows the app as of another day, with what the daily job will have done by then. Only the person who moved it sees that date; nothing is saved, and their changes are refused until they go back to today.

### Module D: Dashboard
Filters select line items: free text, PO #, project, line item, employee ID, and status (including *Open vacancy*). **Every KPI, project row, PO row and total is recalculated** from that selection on the server. Totals are shown in the POs' own currency; when POs with different currencies are combined, a note explains that no exchange-rate conversion is applied.

### Module E: Monthly invoices
`Amount = Monthly rate / calendar days in month × billable active days`
- Both ends count inclusively, and days are clipped to the PO period.
- Each **assignment** becomes one row, so a mid-month resignation and its backfill on the same line produce two rows. Those rows are tagged *Backfill handover*.
- Printed invoices carry your company letterhead and footer from Settings.
- You can export CSV or Excel, use **PDF** (the browser's print view), and **Issue** an invoice to store it with a number.

---

## 4. REST API (summary; full docs at `/swagger-ui.html`)

All endpoints except sign-in, `/api/auth/me` and `/api/settings/public` need a signed-in session. Change requests (POST/PUT/PATCH/DELETE) must send the `X-XSRF-TOKEN` header with the value of the `XSRF-TOKEN` cookie.

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/login` · `/api/auth/logout` | Sign in / out (session cookie) |
| GET | `/api/auth/me` | Current user and permissions |
| POST | `/api/auth/change-password` | Change own password |
| GET/POST/PUT/DELETE | `/api/users` · `/api/users/{id}` · POST `/api/users/{id}/reset-password` | User administration (admin) |
| GET · PUT | `/api/settings` · GET `/api/settings/public` | Company settings (PUT = admin) |
| GET | `/api/audit?limit=` | Activity log (admin) |
| GET | `/api/dashboard?q=&poNumber=&project=&lineItem=&employeeId=&status=` | KPIs, projects, POs and lines |
| GET/POST · PUT/DELETE | `/api/projects` · `/api/projects/{id}` | Projects |
| GET/POST · PUT/DELETE | `/api/purchase-orders` · `/api/purchase-orders/{id}` | POs |
| POST · PUT/DELETE | `/api/purchase-orders/{id}/line-items` · `/{lineId}` | Line items |
| PATCH | `/api/purchase-orders/{id}/status` | ACTIVE / CLOSED |
| GET | `/api/allocation-options` | Free line-item slots and open vacancies |
| GET | `/api/employees?q=&status=` | Directory |
| GET · PUT · DELETE | `/api/employees/{id}` | Profile / update / delete |
| GET | `/api/employees/next-id` · `/api/employees/check-unique?...` | Next ID / live duplicate check |
| POST | `/api/employees` | Onboard (409 duplicate, 422 missing allocation) |
| PUT | `/api/employees/{id}/last-working-day` | `{lastWorkingDay, requireReplacement}` |
| POST | `/api/employees/{id}/transfer` | Move to another line item |
| GET | `/api/vacancies?status=` · POST `/api/vacancies/{id}/cancel` | Vacancies |
| POST | `/api/resumes/parse` (multipart `file`) | Resume extraction and duplicate pre-check |
| GET | `/api/invoices/preview?year=&month=&projectId=&poNumber=` · `/preview/export?format=csv\|xlsx` | Generate / export |
| POST/GET · GET/DELETE | `/api/invoices` · `/api/invoices/{id}` · `/{id}/export` | Issue / list / view / delete / export |
| GET/PUT/DELETE | `/api/system/date` · POST `/api/system/lifecycle/run` | Date simulator / run the job (admin) |

Errors are always JSON: `{status, message, fieldErrors: {field: message}}`.
- 401 means sign in.
- 403 means not allowed.
- 409 means a duplicate.
- 422 means a business rule was broken.

---

## 5. Project layout

```
backend/
  src/main/java/com/poms/
    domain/        JPA entities (Employee, PurchaseOrder, PoLineItem, PoAssignment, VacantPosition, Invoice, AppUser, AuditEntry…)
    repository/    Spring Data repositories
    service/       Business logic: EmployeeService, PurchaseOrderService, LifecycleService, DashboardService, InvoiceService,
                   SettingsService, UserService, AuditService, ProRata, Normalizer, ResumeParserService, ExportService…
    security/      SecurityConfig, CSRF, active-user check, login lockout, first-admin bootstrap
    web/           REST controllers + DTOs
    config/        CORS, SPA routing, lifecycle interceptor, properties
    common/        Error model + global exception handler
  src/main/resources/db/migration/   V1 schema, V2 users/settings/audit
  src/test/…       Unit + integration tests
frontend/
  src/pages/       Login, Dashboard, Employees, EmployeeProfile, AddCandidate, Invoices, Settings
  src/components/  UI kit, System Date bar, brand mark, password change
deploy/            PostgreSQL script, env template, Windows service, systemd unit, nginx, backup scripts
```

## 6. Suggested next steps
- **Single sign-on** (Microsoft Entra ID / Google Workspace via OIDC) instead of app passwords.
- **Excel import** of existing employees and POs for the initial load.
- **VAT/tax lines** on invoices, and PDF generation on the server.
- Email notifications when an LWD is near or a vacancy has been open for N days.

## Troubleshooting
- `Unable to establish loopback connection` when starting on Windows: this is a JDK issue with very long temp paths. Start with
  `java "-Djdk.net.unixdomain.tmpdir=C:\Temp" -jar backend\target\po-management-system-1.0.0.jar`.
- Lost the first-start password: stop the app and start it once with `$env:ADMIN_RESET="true"; $env:ADMIN_PASSWORD="<temporary>"`.
- To reset the demo data: stop the app and delete the `data\` folder. A new admin password is printed at the next start.
- More in [DEPLOYMENT.md → Troubleshooting](DEPLOYMENT.md#troubleshooting).
