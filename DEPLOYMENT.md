# Deployment guide: from your PC to company use

This guide takes the application from a developer PC to a server that your whole company can use at an address like `https://poms.yourcompany.com`.

```
 Employees' browsers ──HTTPS──▶  Reverse proxy (nginx or IIS)  ──▶  App (Java, port 8080)  ──▶  PostgreSQL database
                                 certificate, port 443              one .jar file                daily backups
```

**Time needed:** about 2–3 hours the first time. Updates later take about 10 minutes.

**Who does what:**
- Steps 1–3 and 6–9 are usually done by IT, or by whoever manages your servers.
- Step 4 is done on a developer PC.
- Step 10 is done by the person who will administer the app.

---

## Quick start: one office PC with PostgreSQL, shared on the network

Use this to share the app with colleagues on the office network (or VPN) without a separate server. The steps further down (proxy, HTTPS, service) can be added later.

1. **On the PC that will host it,** install:
   - **Java 21+** from <https://adoptium.net>
   - **PostgreSQL 16:**
     ```powershell
     winget install -e --id PostgreSQL.PostgreSQL.16
     ```
     During the install, choose a password for the `postgres` administrator and keep it safe.
2. **Stop the app** if it's running, so the current database file isn't in use.
3. **Run the one-time setup** in an **Administrator** PowerShell, from the project folder:
   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\office\setup-office.ps1
   ```
   It creates the `poms` database and login (you choose the password), writes the private settings file `deploy\office\poms.env`, copies **all current data** from `data\poms.mv.db` into PostgreSQL (row counts are checked), and opens port 8080 for the office network only. The old `data\poms.mv.db` is only read, never changed, so it stays as a fallback.
4. **First start.** This sets a temporary password for `admin`, which you change at sign-in:
   ```powershell
   powershell -ExecutionPolicy Bypass -File deploy\office\start-poms.ps1 -ResetAdmin
   ```
   After that, start it without `-ResetAdmin`. Demo sign-in buttons are off; give each colleague their own account under **Admin & Permissions**.
5. **Colleagues open** `http://<host-pc-name>:8080`. The host PC must stay on, and the app must be running.
6. **Back up nightly:** schedule `deploy\backup\backup-postgres.ps1` (instructions inside). The setup already stored the database password it needs in `%APPDATA%\postgresql\pgpass.conf`.

**Moving data again later** (for example to a bigger server): `java -jar po-management-system-1.0.0.jar transfer-from-h2 --help` copies a built-in database file into any PostgreSQL. From PostgreSQL to PostgreSQL, use `pg_dump` / `pg_restore` (Step 9).

## Step 1: Get a server

| | Minimum | Recommended (up to ~200 users) |
|---|---|---|
| CPU / RAM | 2 vCPU / 2 GB | 2–4 vCPU / 4 GB |
| Disk | 10 GB | 40 GB (database and 30 days of backups) |
| OS | Windows Server 2019+ or Ubuntu 22.04+ | either |

The app and the database can share one server. Larger companies often use a managed database instead, such as Azure Database for PostgreSQL, Amazon RDS or Cloud SQL. In that case skip the PostgreSQL install in Step 3 and use the connection details your provider gives you.

## Step 2: Install the software on the server

| Software | Why | Get it |
|---|---|---|
| **Java 21** (Temurin JRE or JDK) | runs the app | <https://adoptium.net> (Windows `.msi`; Ubuntu: `sudo apt install openjdk-21-jre-headless`) |
| **PostgreSQL 16** | the database | <https://www.postgresql.org/download/> (Ubuntu: `sudo apt install postgresql`) |
| **nginx** (Linux) or **IIS + URL Rewrite + ARR** (Windows) | HTTPS front door | Ubuntu: `sudo apt install nginx` |

Check Java with:
```powershell
java -version
```
It must say version 21 or higher.

> Node.js is **not** needed on the server. It is only needed on the PC that builds the app (Step 4).

## Step 3: Create the database

1. Open [deploy/postgres/create-database.sql](deploy/postgres/create-database.sql) and replace `CHANGE-ME-to-a-strong-password` with a strong password. Write it down; it becomes `DB_PASSWORD`.
2. Run the script as the PostgreSQL administrator.

   Windows:
   ```powershell
   & "C:\Program Files\PostgreSQL\16\bin\psql.exe" -U postgres -f deploy\postgres\create-database.sql
   ```
   Linux:
   ```
   sudo -u postgres psql -f create-database.sql
   ```

That's all. **Don't create tables yourself.** On first start the application creates every table, and on each upgrade it migrates them automatically (Flyway, scripts in `backend/src/main/resources/db/migration`).

## Step 4: Build the application (on a developer PC)

```powershell
.\build.ps1
```

This produces **one file**, `backend\target\po-management-system-1.0.0.jar`, which contains the backend, the web interface and the database scripts. Copy it to the server, for example to `C:\Apps\poms\` or `/opt/poms/`.

## Step 5: Configure it

All settings come from environment variables. Copy [deploy/poms.env.example](deploy/poms.env.example) and fill it in. The essential ones:

| Variable | Set to | Why |
|---|---|---|
| `SPRING_PROFILES_ACTIVE` | `postgres` | use PostgreSQL instead of the built-in demo database |
| `DB_URL` | `jdbc:postgresql://localhost:5432/poms` | where the database is |
| `DB_USER` / `DB_PASSWORD` | `poms` / the password from Step 3 | database login |
| `ADMIN_USERNAME` / `ADMIN_PASSWORD` | e.g. `admin` / a temporary password | the **first administrator**, created only on the very first start. They must choose a new password when they first sign in. |
| `SEED_DEMO_DATA` | `false` | start with an empty database, not the demo data |
| `ALLOW_DATE_SIMULATION` | `false` | turns off the "System Date" test tool |
| `COOKIE_SECURE` | `true` | required once the site is on `https://` |
| `SERVER_ADDRESS` | `127.0.0.1` | only the reverse proxy can reach the app directly |

Optional: `PORT` (default 8080), `SESSION_TIMEOUT` (default `8h`), `LIFECYCLE_CRON` (default every night at 00:05), `TZ` (time zone, Linux/Docker).

> If `ADMIN_PASSWORD` is left empty, a random one is generated and printed **once** in the application log at first start.

## Step 6: First start and check

Start it by hand once to see that everything works.

Windows PowerShell, with the variables set in that window:
```powershell
$env:SPRING_PROFILES_ACTIVE="postgres"; $env:DB_URL="jdbc:postgresql://localhost:5432/poms"; $env:DB_USER="poms"; $env:DB_PASSWORD="<db password>"; $env:ADMIN_PASSWORD="<temporary admin password>"; $env:SEED_DEMO_DATA="false"; $env:ALLOW_DATE_SIMULATION="false"; java -jar po-management-system-1.0.0.jar
```

Wait for `Started PomsApplication`, then check:

1. On the server, open `http://localhost:8080/actuator/health`. It should show `{"status":"UP"}`.
2. Open `http://localhost:8080` and sign in with `ADMIN_USERNAME` / `ADMIN_PASSWORD`.
3. Choose your own administrator password when asked.
4. Stop the app with **Ctrl+C**. Next it runs as a service.

## Step 7: Run it as a service (starts with the server)

**Windows** (using WinSW, a small free service wrapper):
1. Download `WinSW-x64.exe` from <https://github.com/winsw/winsw/releases>.
2. Rename it to `poms-service.exe` and put it in `C:\Apps\poms\` next to the jar.
3. Copy [deploy/windows/poms-service.xml](deploy/windows/poms-service.xml) there and fill in the values. Restrict who can read that file.
4. In an **Administrator** PowerShell, in that folder, install the service:
   ```powershell
   .\poms-service.exe install
   ```
5. Start it:
   ```powershell
   .\poms-service.exe start
   ```

**Linux** (systemd): follow the steps at the top of [deploy/linux/poms.service](deploy/linux/poms.service). In short, copy the jar to `/opt/poms/app.jar` and the settings to `/etc/poms/poms.env`, then run `sudo systemctl enable --now poms`. Read the logs with `journalctl -u poms -f`.

**Docker**, if your company uses containers: see [docker-compose.yml](docker-compose.yml). It runs PostgreSQL and the app together. Put the passwords in a `.env` file, then run `docker compose up -d --build`.

## Step 8: Give it a company address with HTTPS

1. Ask IT for a DNS name pointing to the server, e.g. `poms.yourcompany.com`.
2. Get a certificate for that name: from your IT department's certificate authority, or free from Let's Encrypt (`sudo certbot --nginx` on Linux).
3. Set up the reverse proxy.
   - **Linux/nginx:** copy [deploy/nginx/poms.conf](deploy/nginx/poms.conf) to `/etc/nginx/conf.d/`, set `server_name` and the certificate paths, then run `sudo nginx -t && sudo systemctl reload nginx`.
   - **Windows/IIS:**
     1. Install *URL Rewrite* and *Application Request Routing*.
     2. Enable the proxy (ARR → Server Proxy Settings → Enable).
     3. Create a site bound to `https` with your certificate.
     4. Add a reverse-proxy rule to `http://127.0.0.1:8080`.
     5. Add the server variable `HTTP_X_FORWARDED_PROTO` = `https`.
4. Firewall: open **443** (and 80, which redirects to 443) to the company network. **Do not** expose 8080 or the database port 5432.
5. Make sure `COOKIE_SECURE=true` and restart the service.

Users now open `https://poms.yourcompany.com`.

## Step 9: Back up every night

The PostgreSQL database holds all your data. Back it up.

- **Windows:** schedule [deploy/backup/backup-postgres.ps1](deploy/backup/backup-postgres.ps1) daily in Task Scheduler. The instructions are inside the script.
- **Linux:** schedule [deploy/backup/backup-postgres.sh](deploy/backup/backup-postgres.sh) with cron.
- Copy the backup folder to another machine or to cloud storage. A backup kept only on the same server doesn't protect you if that server fails.
- **Test a restore** every few months on a test database:
  ```
  pg_restore --clean --if-exists -h localhost -U poms -d poms_test poms-YYYYMMDD-HHMM.dump
  ```

## Step 10: Set up the company in the app (administrator)

Sign in as the administrator and open **Settings**.

| Tab | What to set |
|---|---|
| **Company** | Company name, logo, brand colour, and the address/tax number printed on invoices |
| **Regional & numbering** | Default currency (e.g. USD, EUR, EGP), number and date format, Employee ID prefix (e.g. `EMP-`), invoice number prefix (e.g. `INV-`), invoice footer (payment terms, bank details) |
| **Access & system** | Whether managers may delete records. Keep the System Date simulator **off**. |
| **Users** | Create an account for each person. Each gets a temporary password, which you pass on, and chooses their own at first sign-in. |

Roles:
- **Administrator:** everything, including Settings and Users.
- **Manager:** day-to-day work: onboarding, resignations, POs and invoices. They can delete records only if you allow it.
- **Viewer:** read-only; can export invoices.

Then enter your real data in this order:
1. **Projects**
2. **Purchase orders with line items**, on the Dashboard
3. **Employees**: Add Candidate, each linked to a PO line

Every change is recorded in **Settings → Activity log**.

---

## Updating to a new version

1. Run a backup (Step 9).
2. Build the new jar (`.\build.ps1`) and copy it to the server.
3. Stop the service, replace the jar, and start the service.

   Windows:
   ```powershell
   .\poms-service.exe restart
   ```
   Linux:
   ```
   sudo systemctl restart poms
   ```
4. Database changes are applied automatically at start-up. Check the health URL and sign in.

## Deleting records: what the rules are

| Record | Can be deleted when… | Otherwise use… |
|---|---|---|
| Employee | they don't appear on any **issued** invoice (e.g. created by mistake). If they filled a vacancy, it is re-opened. | **Set a last working day**: Resigning, then Resigned, with history kept |
| Purchase order | nobody was ever assigned to it and it was never invoiced | **Close PO**: keeps history, blocks new hires |
| Line item | nobody was ever assigned to it, and it isn't the PO's only line | lower its headcount, or close the PO |
| Project | it has no purchase orders | rename it |
| Issued invoice | it was issued by mistake. The number is never reused. | — |

Deleting is allowed for administrators, and for managers if Settings allows it. You must type the record's ID or number to confirm, and every deletion is written to the activity log.

## Security checklist

- [ ] HTTPS only (`COOKIE_SECURE=true`); port 8080 and the database are not reachable from the network
- [ ] `SEED_DEMO_DATA=false` and `ALLOW_DATE_SIMULATION=false`
- [ ] The first administrator changed the temporary password, and each person has their own account (no shared logins)
- [ ] The settings file or service XML with passwords is readable only by administrators
- [ ] Nightly backups are copied off the server, and a restore has been tested
- [ ] Operating system, Java and PostgreSQL get security updates
- [ ] People who leave the company are disabled in Settings → Users on their last day

Built in:
- passwords are stored as BCrypt hashes
- a username is locked for 15 minutes after 5 wrong passwords
- sessions are cookie-based and sign out after 8 h idle
- CSRF protection is on
- disabled users are signed out immediately
- deletes are guarded by role, and everything is logged

## Troubleshooting

| Problem | Fix |
|---|---|
| `Unable to establish loopback connection` at start (Windows) | A JDK issue with long temp paths. Add `-Djdk.net.unixdomain.tmpdir=C:\Windows\Temp` before `-jar` (already in the service XML). |
| `Connection refused` / `password authentication failed` for the database | Check `DB_URL`, `DB_USER` and `DB_PASSWORD`, and that PostgreSQL is running. On another server, also check `pg_hba.conf` and its firewall. |
| `Validate failed: Migrations have failed` | Someone changed tables by hand, or an old database was copied. Restore the latest backup and start again. |
| Signed out after each click when using https | Your proxy isn't sending `X-Forwarded-Proto: https`. See the nginx/IIS settings in Step 8. |
| Forgot the administrator password | Another administrator can reset it in Settings → Users. If no administrator can sign in, IT starts the app once with `ADMIN_RESET=true` and a temporary `ADMIN_PASSWORD`. The `ADMIN_USERNAME` account is then re-enabled as administrator with that password, and must change it at sign-in. Afterwards remove `ADMIN_RESET` and restart. |
| "Too many failed sign-in attempts" | Wait 15 minutes, or have an administrator reset the password. |
| Need to see what happened | Settings → Activity log, plus the service log (WinSW log file, or `journalctl -u poms`). |

## Option: GitHub + Render (cloud hosting, no server to manage)

The repository includes the files for this:
- [render.yaml](render.yaml) sets up the app and its PostgreSQL database on [Render](https://render.com).
- [.github/workflows/ci.yml](.github/workflows/ci.yml) runs all tests on every push and keeps the built jar, under GitHub → Actions → a run → Artifacts. It also publishes a Docker image to `ghcr.io`.

To set it up:
1. Sign up at render.com (signing in with GitHub is easiest) and allow it to access this repository.
2. In Render: **New → Blueprint**, then pick this repository.
3. Review the two resources (`poms` web service, `poms-db` database). For company use, change the plans from *free* to paid ones before clicking **Apply**. The free web service sleeps when idle, and the free database is deleted after 30 days.
4. Wait for the first deploy (about 5–10 minutes). Render shows the address, e.g. `https://poms-xxxx.onrender.com`.
5. Get the first admin password: open the **poms** service, go to **Environment**, and reveal `ADMIN_PASSWORD`. Sign in as `admin`, then choose your own password.
6. Optional: under **Settings → Custom Domains**, add `poms.yourcompany.com`. Render provides the HTTPS certificate.

After that, every push to `main` on GitHub redeploys the app automatically. Database changes are applied automatically. Render backs up paid databases daily.

## Small pilot without PostgreSQL

For a quick trial with a few users, you can skip Step 3 and leave `SPRING_PROFILES_ACTIVE` unset. The app then uses its built-in database in the `data\` folder. Back it up by copying that folder **while the app is stopped**. Move to PostgreSQL before real use: the built-in database is fine for one server and light use, but has no online backups and doesn't scale.
