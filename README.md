# ONYX StaffConnect

One System. Every Schedule. Instant Availability.

Every department account can personalize its own icon: click the account icon in the top-right corner or the sidebar, choose an icon and color or upload a JPG/PNG/WebP picture (up to 5 MB), then click **Save icon**. **Reset to initials** restores the default. Pictures are cropped and resized to 96×96, validated again on the server, and saved privately in the database. Choices persist across sign-ins and devices; changing an icon does not change account permissions. Existing databases need no migration for this feature.

A working **Phase 1 application** for employee scheduling, attendance, leave approval, and concierge availability. It supports local SQLite and hosted PostgreSQL through `DATABASE_URL`. The Vercel target uses Neon PostgreSQL. The supplied specification is design context; the user's three-stage priority list defines the implemented scope.

## Production department accounts

Names and numeric fields filter invalid characters immediately when typing or pasting. Names support international letters, spaces, hyphens and apostrophes. Employee IDs contain exactly eight digits. Mobile contact fields show a fixed +63 prefix and accept exactly ten remaining digits starting with 9; pasting a local 09 number or a +639 number fills the same number. Contacts are saved in +63 format, and the server rejects invalid or incomplete numbers.

Employees are staff records, not system accounts. Only Admin, Concierge, IT and department monitoring accounts can sign in. Legacy employee login rows are retained solely for historical references, excluded from IT account management, and blocked by authentication. Employee editing or restoration cannot reactivate them.

Admin, Concierge and Marketing have management access (Marketing uses the Admin role): employee and department changes, schedules, attendance verification, leave approvals and system settings. IT has a separate **it** security role: only IT can change login names and passwords for any account or remove departments. BAR, HOUSEKEEPING, MAINTENANCE, SLOT MACHINE TECHNICIAN, CANTEEN and TREASURY use the **monitor** role. Monitors can view published company schedules, both cutoff rosters, availability and attendance, but cannot change operational data. Private employee fields, draft/cancelled schedules, audit records and leave reasons are excluded from monitoring responses. IT retains view-only schedule access. All non-IT self-service password changes and password resets by Admin/Concierge are rejected by the server. Passwords have no minimum length, composition or reuse rule; blank passwords are rejected and a 256-character input limit protects the server. Hashing, login throttling and session revocation remain enabled. Department deletion removes it from active use while retaining history and requires moving/deactivating active employees first.

Run npm run db:migrate to apply the role and IT security migrations, then deploy the updated code before enabling monitoring logins. For a fresh database, npm run create-department-accounts creates the ten department logins with independent random temporary passwords. The script writes credentials only to a Git-ignored file under .local/credentials and requires only IT to replace its own initial password. Other account passwords are managed by IT. It preserves existing accounts and passwords, and does not add employees or schedules. Give each department only its own credentials. For a staged rollout, append -- --pending-monitors to leave monitoring accounts disabled until the new deployment is verified.

The credentials file is private; do not upload it to GitHub, Vercel or chat. Keep database backups separate. A department login is shared department access; use the audit trail with that limitation in mind.

Login names can be updated by IT in Account management; they do not need to be email addresses. Renaming a login preserves its password and signs the account out. Employee email addresses are contact details only; employees do not have login names. Password fields have Show/Hide controls and start masked for each account.

## Neon and Vercel setup — step by step

The application code is prepared for PostgreSQL. Creating the Neon resource alone does not copy the SQLite records or publish the app. No real Neon database has been connected or modified by the local implementation tests.

1. **Finish creating the Neon database in Vercel Marketplace.** Name it `onyx-staffconnect`, select Singapore, and leave Neon Auth and Realtime off. StaffConnect uses its own database-backed authentication. Use separate databases/branches for Development, Preview, and Production; do not point preview deployments at live employee data. See [Vercel storage setup](https://vercel.com/docs/marketplace-storage).
2. **Change the two local sample passwords before transferring employee data.** Create the IT owner account with npm run create-it if it does not exist, sign in as IT and use Account management to replace the two known sample passwords. Only IT can change passwords. The importer refuses the original known sample credentials. Do not send passwords or database URLs in chat or commit them to Git.
3. **Copy Neon's pooled connection string privately.** Open the Neon database's Connect dialog, select its branch/database/role, and enable Connection pooling. The pooled hostname includes `-pooler`. See [Neon connection pooling](https://neon.com/docs/connect/connection-pooling). Create `.env.local` in this project (it is ignored by Git):

   ```dotenv
   DATABASE_URL="PASTE_YOUR_PRIVATE_POOLED_POSTGRESQL_URL_HERE"
   DATABASE_PATH=.local/staffconnect.sqlite
   COOKIE_SECURE=false
   APP_ORIGIN=http://127.0.0.1:3000
   ```

   Keep the full URL exactly as supplied by Neon, including its URL-encoded password. The driver verifies cloud TLS certificates and hostnames. The local HTTP origin and `COOKIE_SECURE=false` are for testing on this computer only. Restart the local server after changing database environment variables.

4. **Create the Neon schema from PowerShell in this project:**

   ```powershell
   npm install
   npm run db:migrate
   ```

   This is a versioned migration and can be run again. Do not apply `database/migrations/001_postgresql_reference.sql`: that file describes an older, separate Supabase design. The runnable Neon schema is `database/postgres/001_staffconnect.sql`. Migrations run explicitly from your terminal, not automatically during a Vercel build or an incoming request.

5. **Transfer your existing SQLite records:**

   ```powershell
   npm run db:import-sqlite
   npm run db:check
   ```

   Import takes a consistent SQLite backup under `.local/backups`, opens the backup read-only, transfers departments, employees, accounts/password hashes, schedules, attendance, leave, roster settings and audit records, then verifies all persistent records before committing. It refuses a nonempty destination and rolls back on a mismatch. The source stays unchanged. Sessions and login attempts are not transferred; users sign in afresh. Automatic cleanup is disabled after import.

   **For a genuinely new system with no existing records**, use `npm run db:initialize`, `npm run create-admin`, `npm run create-concierge`, and `npm run create-it` instead of importing. Those commands create empty default departments and privately prompted accounts, without fictional employees or public default passwords. Do not run `npm run seed` against Neon.

6. **Test locally against Neon:**

   ```powershell
   npm test
   npm run build
   npm run dev
   ```

   Automated tests use isolated test databases; they do not use your application's `DATABASE_URL`. Confirm the real imported employee count, old and new cutoff periods, a known historical schedule, attendance, administrator access, Concierge editing access and department monitoring restrictions, and password changes. Stop the old local server before starting another one on port 3000. Keep SQLite backup files protected and separate from the deployment.

7. **Create/import the Vercel application project from a private source repository.** Use the Next.js preset, Node.js **24.x**, and build command `npm run build`. The repository includes `vercel.json` selecting Singapore (`sin1`). Connect the Neon resource to the correct project under Storage; check that the pooled URL is named `DATABASE_URL`. See [Vercel integration variables](https://vercel.com/docs/marketplace-storage) and [function regions](https://vercel.com/docs/regions).
8. **Configure Vercel Production environment variables:**

   | Variable        | Value                                                                           |
   | --------------- | ------------------------------------------------------------------------------- |
   | `DATABASE_URL`  | Production Neon pooled URL, server-only                                         |
   | `COOKIE_SECURE` | `true`                                                                          |
   | `APP_ORIGIN`    | Exact final URL, e.g. `https://your-project.vercel.app`, with no trailing slash |

   Set the Preview environment to its own Neon test branch and exact preview origin. Never use `NEXT_PUBLIC_DATABASE_URL`. Do not upload `.env.local`, `.local`, backups, or test-cluster files; `.gitignore` and `.vercelignore` exclude them. Redeploy after updating environment variables. [Vercel environment-variable guide](https://vercel.com/docs/environment-variables)

9. **Verify the hosted application before staff use.** Check login, role restrictions, saving/editing a schedule, both cutoff periods, overnight attendance and historical records. Refresh an open concierge dashboard to verify updates; the app uses short authenticated requests every 15 seconds while visible, rather than an indefinite streaming function. Arrange independent backups and test restoration. Company operations need a Vercel plan appropriate for commercial use; [Hobby is restricted to personal/non-commercial use](https://vercel.com/docs/plans/hobby).
10. **Enable oldest-schedule cleanup after verifying the migration and backups.** In Admin → System settings, check **Enable automatic oldest-schedule cleanup at 80% storage usage**, leave **Minimum history to keep** at **3 calendar months**, and Save settings. This is a permanent deletion policy, not automatic archiving.

### What the cleanup does

When creating a new assignment, the server measures the current app database size. At or above 80% of the configured 1,000,000,000-byte budget, it can remove **one oldest eligible completed schedule and its linked attendance** in the same transaction as the new save. It keeps at least three Philippine calendar months, skips open Time In records, and protects current/future assignments. Editing an existing assignment does not trigger cleanup. A failed save rolls cleanup back. The toast identifies a purged date, and an immutable `schedule.retention_purged` audit remains.

The app does not store an archive of purged rows inside the same database. Export/backup records externally before enabling cleanup if they must remain retrievable. Audit logs, employees, accounts and leave records are retained. Deleted space may be reused rather than immediately reducing the provider's size display. The size estimate covers the connected database, not other databases or Neon branches. This policy **cannot guarantee staying below 1 GB** and does not remove monthly compute/transfer limits; monitor total usage in Neon and upgrade when necessary.

## Run locally

Requires Node.js 24 or newer. From this directory:

```powershell
npm install
npm run seed
npm run dev
```

Open [StaffConnect](http://127.0.0.1:3000). The local sample administrator uses `admin@onyx` / `adminonyx`; the sample concierge uses `concierge@onyx` / `conciergeonyx`. These are the only initial accounts; their credentials are in `.local/demo-credentials.txt` (ignored by Git). Setup initializes **IT, CONCIERGE, ADMIN, BAR, HOUSEKEEPING, MAINTENANCE, SLOT MACHINE TECHNICIAN, CANTEEN, TREASURY, and MARKETING**, with no employees, schedules, attendance, or leave requests. Add your employees manually using **Employees → Add employee**, or **Departments → Add employee** to preselect a department. Seeding is explicit, refuses production mode, and leaves an existing database unchanged. These fixed sample credentials are for local use only; no public registration or default production passwords are provided.

## Implemented

- Next.js App Router, React, TypeScript, Lucide icons, responsive black-and-gold interface.
- Real authentication with salted scrypt password hashes, opaque eight-hour sessions stored hashed in the database, HTTP-only SameSite cookies, persistent sign-in throttling, origin checks, and role authorization on every mutation and protected page.
- Administrator-created employee accounts, temporary passwords, mandatory initial password change, reset, and activation/deactivation. Employee creation and editing cannot assign administrator or concierge access; those portal accounts remain separate from employee management.
- Employee and department creation, editing, search, and deactivation. Historical records are preserved unless the administrator explicitly enables the oldest-schedule cleanup policy.
- Individual shifts with templates, week calendar and list views, draft/published/cancelled states, overnight bounds, break duration, day off and holiday duty, database overlap prevention, approved-leave warnings.
- Server-timestamped Time In / Time Out, duplicate protection, administrator verification/corrections with mandatory reasons, scheduled-time snapshots, immutable audit trail.
- Full-day leave submission, overlap validation, private reasons, administrator decisions, pending cancellation, and history. Concierge payloads exclude private leave details and employee contact/account data.
- Searchable concierge directory, department/status/availability/date filters, metric filters, pagination, limited employee detail panel, historical-date treatment, department duty counts.
- Authenticated refresh every 15 seconds while the page is visible, refresh on returning to the tab or reconnecting, and visible stale-data warnings. All counts are calculated from stored records.
- Employee dashboard, schedule, 14-day attendance history, leave history, contact profile, and password change.

## Attendance and duty rules

| Concept                   | Meaning                                                                                                                                                  |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Scheduled                 | A published work assignment, approved by Admin or Concierge.                                                                                             |
| Present                   | An approved shift has started, Time In exists, or an administrator confirmed presence. Remains Present after the shift unless marked absent or on leave. |
| Currently On Duty         | The approved shift is active and no absence, leave, day off, or recorded Time Out overrides it. Actual Time In is optional.                              |
| Off Duty                  | A recorded Time Out or the end of an automatic shift ends availability.                                                                                  |
| Absent                    | Explicit administrator confirmation, never inferred from a shift starting.                                                                               |
| Unconfirmed               | No approved shift or attendance evidence establishes presence; drafts never count.                                                                       |
| On Leave                  | Approved leave overlaps the duty period; pending leave has no effect.                                                                                    |
| Shift Ended · Unconfirmed | Shift ended without Time Out; never counted as currently on duty.                                                                                        |

Previous-day overnight shifts participate in today's availability. Historical dates show attendance and shift details with “Historical record” in place of current availability. Automatic presence is labelled “Automatic · approved schedule”; it does not create Time In/Time Out timestamps or imply verified arrival. Leave/attendance conflicts are flagged only when actual attendance evidence exists. Confirmed absence overrides automatic presence and persists in history with the original scheduled hours and an audit record. Admin and Concierge can correct an absence back to present. Department monitors and IT cannot change attendance.

## Architecture and storage

`src/lib/domain.ts` holds pure date/status rules. `src/lib/service.ts` owns asynchronous transactional workflows and whitelisted role-specific snapshots. `src/lib/auth.ts` handles session authentication. `src/lib/db.ts` selects PostgreSQL when `DATABASE_URL` is set and local SQLite otherwise; it refuses SQLite on Vercel. PostgreSQL uses pooled connections, verified cloud TLS, serializable transactions with bounded retries, overlap prevention, and immutable audit triggers. Snapshot queries fetch assignments and attendance in batches. `src/app/api/[...path]/route.ts` exposes authenticated data, storage estimates, authentication, and action routes. The React workspace uses the same server records in all three portals.

Without `DATABASE_URL`, the local server uses Node's built-in SQLite with a persistent `.local/staffconnect.sqlite` file and the runtime migrations under `database/migrations`. Role restrictions are enforced by the application backend; database credentials/files remain private to the server operator. Neon uses the existing application accounts and password hashes; no separate hosted authentication product is required.

`database/postgres/001_staffconnect.sql` is the runnable PostgreSQL migration and has been tested against an isolated PostgreSQL server. `database/migrations/001_postgresql_reference.sql` remains an unused historical Supabase reference and must not be applied for this Neon setup. Database access stays server-side; never expose connection strings or grant browser users direct table access.

## Verification

```powershell
npm test
npm run typecheck
npm run build
```

Automated tests cover overnight shifts, timed-out and ended-shift availability, grace periods, leave conflicts and privacy, restricted mutations, employee isolation, draft visibility, duplicate attendance, original schedule preservation, database overlap constraints, rollback, and immutable audits. Browser verification covers the three portals, search, filters, and the main employee attendance workflow. `scripts/smoke.mjs` exercises live HTTP authentication and authorization against a running, seeded local server:

```powershell
node scripts/smoke.mjs
```

## Local administrator guide

### Department working schedule

Open **Employee scheduling → Department roster** to use the editable sheet format. All departments follow the company cutoffs: **26th through the 10th of the next month**, and **11th through the 25th**. The roster opens on the cutoff containing today's Philippine date. Choose the cutoff and starting month, or use Previous/Next to move between consecutive company cutoffs. **Current cutoff** returns to the active period. Start/end dates and the number of days are calculated automatically, including February, leap years, and December–January. Employee names and positions come from the employees you enter manually; the roster creates no sample staff.

On wider screens, the full cutoff fits across the table without horizontal scrolling, with the date and weekday on separate lines. Narrow layouts show all cutoff dates in a three-column grid under each employee; dates remain editable without swiping sideways. Click an empty cell to assign a shift. Saved assignments have **Edit** and **Delete** controls; editing opens the existing shift and **Save changes** updates it. The quick presets are **0600H–1500H** in peach, **1300H–2200H** in green, **2100H–0600H** in blue, **0800H–1700H** in teal, and **OFF** in yellow, with **LEAVE** immediately beside OFF. Select **Custom Shift** to enter start and end times, including overnight duty. Selecting it after OFF enables the time fields again. Breaks, remarks, and approved-leave acknowledgements remain editable. The schedule form publishes assignments automatically and has no Publication status field. Multiple assignments on one work date appear separately. Delete removes the assignment from the roster while retaining its cancelled record and audit history; the list's **Show removed schedules** option reveals those records.

Admin, Concierge, and Marketing can **drag an employee name up or down** in the department roster to change row positions. The order saves automatically for that department, persists across cutoffs and reloads, and is shared by monitoring views, print previews, and PDF exports. Keyboard users can focus an employee name and press **Arrow Up / Arrow Down**. Reordering search results moves only those matching employees within their existing slots; hidden employees keep their positions. New employees appear after the saved rows. Concurrent edits show a refresh message rather than overwriting another user's order. IT and monitoring accounts can view the saved order but cannot change it. This uses existing database settings and needs no migration.

**LEAVE** opens an administrator-approved leave form for the selected employee and date. Choose the leave type, dates, and confidential reason. Replacing overlapping work or OFF assignments requires checking the replacement option; any replaced assignments remain in history. Shifts with recorded attendance cannot be replaced. Saved leave appears as a purple **LEAVE** cell, which can be clicked to edit or remove the approved leave. Removing leave does not automatically restore previously cancelled shifts.

**Edit heading & notes** saves a separate title, copy label, and instructions for each department. The month/year heading follows the selected dates automatically, including periods spanning two months. **Print schedule** opens an authenticated, fixed preview in a new tab using the selected department, cutoff, and employee search. **Print** opens the browser print dialog; the separate **Save PDF** button downloads a landscape PDF directly without opening that dialog. Download filenames and print document titles follow the selected department, such as `admin-schedule.pdf` or `concierge-schedule.pdf`. This preview has no dashboard refreshes, live clock, glass effects, automatic printing, or automatic closing, so the document stays unchanged while the print dialog is open. Monitoring accounts see published schedules only. Employee IDs, private contact details, developer credits, and Draft markers are excluded from both outputs.

Clicking **Print schedule** first checks every date in the selected department's full cutoff for at least one published **0600H–1500H**, **1300H–2200H**, and **2100H–0600H** assignment. Missing coverage displays a popup on the scheduling page with the exact dates and missing shift names; no preview tab opens. Complete schedules proceed to the isolated print preview. Print rechecks coverage when clicked; PDF requests and direct preview URLs validate again on the server. OFF, approved leave, confirmed absences, cancelled assignments, and unpublished assignments do not provide coverage. Office and custom assignments remain allowed but do not substitute for the three standard shifts. Employee search does not change the department coverage check. This applies to Admin, Concierge, Marketing (Admin role), and monitoring exports. Overnight assignments still end on the following date internally, without a **+1 DAY** display label.

To undo a mistaken absence, click the red **ABSENT** cell, select **Remove absence / allow shift editing**, enter the correction reason, then click **Remove absence**. The original absence remains in the audit trail. The shift returns to automatic schedule attendance, and its normal **Edit shift** and **Delete** controls become available again. Admin, Concierge, and Marketing can make this correction. Recorded Time In/Out and verified presence cannot be cleared through this option.

Admin can remove an employee using **Employees → Delete → Confirm**. This removes the employee from the directory and active monitoring, revokes any legacy employee login sessions. Schedule, attendance, leave, and audit history remain available. Only Admin can delete or restore employees; Concierge retains employee editing and scheduling access.

To restore an employee, Admin selects **Show deleted employees → Restore → Confirm**. The employee must have an 8-digit ID and an active department. Restoring an employee never creates or reactivates a login. Admin can edit a deleted employee's details before restoring them. Empty schedule cells display **+**; for inactive employees, clicking it explains how to activate or restore the employee before assigning a new shift.

Before deploying this employee deletion update, run `npm run db:migrate` against the intended Neon database to add migration `004_employee_deletions`. It adds a history marker table without deleting existing records or changing passwords.

OFF prevents a new shift from starting on that work date, while allowing the previous date's overnight shift to finish. Working shifts still cannot overlap. Assignments with recorded attendance open as read-only shift details; use attendance corrections to preserve their original schedule history. Draft assignments are visible only to Admin and Concierge. Approved-leave conflicts are flagged, and changes use the same audit and synchronization workflows as the other schedule views.

1. Sign in as Admin or Concierge. Open Employees and select **Add employee**. Enter each employee's details and choose their department. Employees are staff records only; adding one does not create credentials or a system login. You can manage departments through the interface.
2. Create individual work schedules using a shift template or custom times. A shift ending at or before its start finishes the following day. Drafts remain administrator-only. Publish once reviewed.
3. Approved work shifts automatically count as Present once they start and Currently On Duty during their scheduled hours, unless an exception overrides them. Admin and Concierge manage attendance corrections; employees do not sign in or record their own attendance.
4. To record absence, open Employee scheduling, select the department and cutoff, then click **Mark absent** under the person's shift. Enter a reason and select **Save attendance correction**. The roster displays ABSENT and Overview excludes that shift from automatic presence and duty. To reverse a mistake, click the absent shift and choose **Confirm present / correct timestamps**. You can also open an employee's row in Overview and choose **Verify or correct attendance**. If mistaken Time In timestamps already exist, explicitly choose to clear them when recording absence; the audit preserves their original values. Recorded attendance locks schedule edits/deletion.
5. Review pending leave in Leave Management. Approved leave affects the department monitoring views within the synchronization interval.
6. Use the concierge portal to answer presence and current-duty questions. Check the selected date and live connection before relying on the displayed status.

## Local production-mode evaluation

```powershell
npm run build
npm start
```

This binds only to `127.0.0.1`. For Vercel, follow the Neon instructions above. Configure HTTPS, `COOKIE_SECURE=true`, `APP_ORIGIN`, private credentials, backups, monitoring, and the intended retention policy. A SQLite file must stay on a persistent local/Node host; it cannot be the Vercel database. No hosted project has been published from this workspace yet.

For an empty database without demonstration records, use `npm run create-admin` in an interactive terminal. The password prompt is hidden and rejects blank passwords. The script refuses to create another bootstrap administrator after one already exists. Configure `DATABASE_PATH` in `.env.local` before bootstrapping a separate database; never reuse the demonstration database for actual employee records.

## Backup and recovery

For this local server, stop the application before backing up the database. Copy the `.local/staffconnect.sqlite` file plus any remaining `-wal` and `-shm` sidecars together to a protected backup directory. Encrypt backups and restrict access because they contain private employee information and password hashes. Keep credentials separate. Restore the saved database files while the server is stopped, set `DATABASE_PATH` if needed, start the server, and verify known employee/shift/leave records and login before resuming use. Test restoration regularly. PostgreSQL deployment should use the provider's managed backups and point-in-time recovery with a documented restore drill.

## Production verification — 28 November 2026

See [PRODUCTION-REVIEW.md](PRODUCTION-REVIEW.md) for the current findings, test evidence, live readiness blockers, and deployment steps.

```powershell
npm test
npm run build
npm run test:runtime
npm run db:check
```

`test:runtime` creates a new disposable database, random test credentials, and a local production server. It never connects to Neon and refuses live hosts. The server stops when checks finish; its private fixtures remain ignored under `.local/runtime-*`. Do not run the obsolete smoke command against a live deployment.

GitHub Actions now runs SQLite and PostgreSQL regression tests, a dependency audit, the production build, and isolated HTTP checks on pushes and pull requests. `db:check` is a read-only check of the configured PostgreSQL database; it exits unsuccessfully if migrations, required privileged accounts, public sample passwords, or active employee IDs need attention.

## Next stages

### Planned modules

Phase 2: report filters, Excel/PDF/CSV exports, bulk and recurring scheduling, notification history and delivery, analytics, monthly calendar, richer employee fields, partial-day leave, private supporting attachments, configurable shift/leave types, logo upload, and provider-based password recovery.

Phase 3: QR attendance, biometric integration, and payroll integration, each behind a separate integration boundary.

Advanced integrations remain future work. Provider backup/recovery, production capacity and organizational security/privacy acceptance need operational verification; see the current production review. No Phase 2 or Phase 3 features are represented by nonfunctional buttons.
