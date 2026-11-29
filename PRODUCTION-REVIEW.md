# StaffConnect production review — 28 November 2026

The revised application passed the checks below. Production sign-off is **conditional**: the configured Neon database still contains a privileged account using a public sample password, and the requested cleanup policy remains disabled. Password rotation and enabling retention were prepared but automatic approval review blocked their execution pending specific owner approval. No production passwords or retention settings were changed.

## Fixed during this review

| Finding                                                                                                         | Resolution                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Presence from an earlier shift could hide a current absence, leave, or day off.                                 | Current exceptions take precedence in the employee row; per-shift history and the day's presence count remain available. Added a regression test for the multiple-shift absence case.                |
| A device with an incorrect clock could mislead the workspace clock and date controls.                           | Clock advances from server time using a monotonic timer. Today controls and history requests use the server's Philippine date. Overview follows midnight only while displaying the current day.      |
| Old responses could overwrite a newly selected date; pagination could show an empty page after records changed. | Date-aware response guard and page clamping. Verified page 3 of 20 records moved to page 2 of 14 records after changes.                                                                              |
| A stalled request could leave login or save controls busy indefinitely.                                         | Requests abort after 20 seconds with a retry message. Added timeout and network-error tests. A timeout does not prove a write failed: refresh before repeating a save.                               |
| A dialog could be dismissed during a save; dialogs lacked explicit accessible names.                            | Busy close/cancel controls are disabled or guarded; dialogs reference their title.                                                                                                                   |
| Unexpected page/database errors had no useful recovery page.                                                    | Added branded error and missing-page screens. Verified the outage fallback and the restored service.                                                                                                 |
| Suspended Vercel functions could retain idle database connections.                                              | Attached Vercel's official pool lifecycle helper, reduced idle time, bounded SQL execution/idle transactions, and return retryable errors for temporary database failures.                           |
| A forgotten secure-cookie setting could weaken a Vercel deployment.                                             | Vercel session cookies are always Secure; local HTTP development still works. Existing HttpOnly, SameSite, session revocation, and CSRF controls remain.                                             |
| Smoke tests assumed Concierge was view-only and depended on obsolete sample credentials.                        | Replaced them with generated, isolated fixtures and current tests for five roles. The runner refuses live hosts and always clears DATABASE_URL.                                                      |
| Updates had no automated verification workflow.                                                                 | Added GitHub Actions for dependency audit, SQLite/PostgreSQL tests, build, and isolated HTTP checks. The workflow has read-only repository permission and requires no production secrets.            |
| Two sample employees had invalid-length IDs.                                                                    | Owner explicitly requested removal. Both employees and their logins were deactivated in Neon, sessions revoked, and an audit retained. Historical assignments remain intact. No IDs were fabricated. |
| Readiness checks only checked the original database migration and canonical login names.                        | Check all three migrations, active Admin/Concierge/IT accounts, sample passwords by role, active 8-digit employee IDs, and storage.                                                                  |

## Verification evidence

| Check                               | Result                                                                                                                                                                                                               |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| SQLite/domain/security suite        | 101 passed, 4 PostgreSQL-only checks skipped                                                                                                                                                                         |
| Isolated PostgreSQL 18 suite        | 71 passed, no skips; includes migration/import, concurrency, role checks, retention and attendance corrections                                                                                                       |
| Production build and TypeScript     | Passed                                                                                                                                                                                                               |
| Production HTTP checks              | Passed: five account roles, login/logout, private-data boundaries, CSP nonce/script markup, cookie flags, CSRF, body limits, redirects, 404, storage permissions, Admin/Concierge absence override                   |
| Dependency audit                    | Zero reported vulnerabilities after adding the official Vercel helper                                                                                                                                                |
| Responsive browser checks           | Login at 320px, overview/employee form/roster at 390px, roster at 768px, desktop workflows at the default viewport; no horizontal page overflow in the measured views. Wide roster scrolls inside its own container. |
| Browser scheduling                  | Created an overnight shift, changed it to 08:00–17:00, then removed it while retaining its cancelled history                                                                                                         |
| Browser validation                  | Seven-digit employee ID rejected with an exact 8-digit message                                                                                                                                                       |
| Browser console                     | No errors during the normal tested workflows; deliberate outage generated the expected server failure and recovery UI                                                                                                |
| Bounded local concurrency check     | 20 simultaneous authenticated reads, 200 synthetic employees, zero failures; p95 794ms, max 843ms, local SQLite. This is a smoke check, not a Neon/Vercel capacity guarantee.                                        |
| Public deployed login               | HTTP 200 over HTTPS; CSP, HSTS, DENY framing and private/no-store caching present                                                                                                                                    |
| Configured Neon read-only readiness | Connection and all migrations ready; active Admin/Concierge/IT configured; storage approximately 8.8MB of the app's configured 1GB budget (0.9%). Public sample password remains; cleanup disabled.                  |

GitHub Actions itself has not run yet; it will run after the owner pushes this work. The newly edited source is not deployed until that push completes and Vercel reports Ready. The public-site check therefore does not certify the new source as deployed.

The final Neon check confirmed **zero active employees with invalid-length IDs** after the owner-approved sample cleanup. Its unsuccessful readiness exit is intentional while a public sample password remains. Seven traced server artifacts were checked; no `.local` or `.env` runtime files were included. Only `.env.example` is tracked by Git.

## Remaining production actions

1. **Replace public sample passwords.** Sign in as IT, open Account management, and set private passwords for Admin/Concierge. Alternatively approve the prepared rotation: only accounts still matching the public sample passwords are reset, their sessions revoked, and replacement credentials delivered to an ignored, private file under `.local/credentials/`. IT's own password is not changed. Password minimum-length/composition restrictions remain as requested by the owner.
2. **Enable the previously requested cleanup policy if approved.** Admin/Concierge → System settings → enable automatic cleanup at 80%, retain at least three calendar months. It is currently off. It permanently removes at most one eligible old schedule per new assignment and does not guarantee that total storage can never grow; audit logs and other records also occupy storage. Monitor usage and upgrade before capacity is exhausted.
3. **Rotate the Neon database password previously shared in chat if it has not already been rotated.** Update the private local/Vercel DATABASE_URL and redeploy. This was not performed during the review because coordinating the credential with Vercel is required to avoid an outage. Never commit or send the new URL in chat.
4. **Verify managed backups and restoration.** A live Neon backup/restore drill, provider retention, billing/usage limits, uptime alerts and Vercel project settings were not verified by repository access. Arrange a recovery owner and test restoration into an isolated branch before business-critical reliance.
5. **Deploy and pilot.** Review the diff, commit/push manually, wait for Vercel Ready, then check the hosted Admin/Concierge/IT/monitor accounts and a complete company cutoff. Use a separate database for Preview deployments.

## Repeatable checks

```powershell
npm ci
npm test
npm run build
npm run test:runtime
npm run db:check
```

PostgreSQL tests require a dedicated loopback server and TEST_DATABASE_URL; `tests/database-fixture.ts` creates isolated schemas and refuses remote test targets. The runtime test creates a disposable SQLite database under `.local/runtime-*`, random test credentials, and its own production server. It never reads live credentials or imports real employee data. It stops the server after checking it. Private logs/fixtures are ignored by Git and Vercel.

This review is bounded evidence of the tested behavior. It does not establish that every possible defect, attack, browser combination, network failure, or future dependency vulnerability has been eliminated.

Implementation references: [Vercel database-pool lifecycle guidance](https://vercel.com/kb/guide/connection-pooling-with-functions), [official checkout action](https://github.com/actions/checkout), [official Node setup action](https://github.com/actions/setup-node). Error-boundary behavior was checked against the installed Next.js 16.4.5 documentation.
