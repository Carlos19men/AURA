# Group 3 verification matrix

This maps the [18 original requirements](../../docs/REQUERIMIENTOS_GRUPO_3.md) to local checks. Use the [workspace commands](README.md) to repeat them. Links point to tests or the offline prototype. No change to the original scope has been ratified. Provider fixtures, local database tests and prototype exercises do not establish acceptance in the shared AURA environment.

| ID | Observed result | Evidence | Still to verify |
|---|---|---|---|
| RF-CS-01 | One class splits 08:00–11:00 into two free hours. Overlaps are counted once. | [Availability](test/availability.spec.ts), [simulated agenda](test/syncacademia.spec.ts) | Authorized SyncAcademia data under A-02 |
| RF-CS-02 | A 25-minute minimum drops 20 minutes and keeps 25. | [Availability](test/availability.spec.ts) | Student-selected settings in chat |
| RF-CS-03 | Reviews use Monday and Wednesday before a Friday exam. | [Planner](test/planner.spec.ts) | Study with students |
| RF-CS-04 | With 30 assessments and 90 minutes available, the plan reports 2,320 minutes pending. One missed and one completed session leave 2,280 pending after the next 80 minutes are scheduled. | [Planner](test/planner.spec.ts), [HTTP and PostgreSQL](test/database/plans.db.ts) | Repeat in the shared chat with students |
| RF-CS-05 | Two 40-minute sessions fit a 90-minute window. Unequal 30- and 50-minute windows also fit 80 minutes. | [Planner](test/planner.spec.ts) | Validate the estimation rule |
| RF-CS-06 | A confirmed revision has its own ID. Missed work carries forward and the original stays accessible. | [Planner](test/planner.spec.ts), [HTTP plans](test/database/plans.db.ts) | Real confirmation and cancellation in chat |
| RF-CS-07 | Two iCalendar exports parsed back to the expected session times in Caracas. | [HTTP plans](test/database/plans.db.ts) | Import on the target device |
| RNF-CS-01 | The offline prototype fits the tested mobile and desktop widths. | [Six chat views](../../docs/BOCETOS_GRUPO_3.html) | Real mobile and desktop interaction under V-01 |
| RNF-CS-02 | The exported calendar parses locally without synchronizing. | [Calendar checks](test/database/plans.db.ts) | Airplane mode on the student's device |
| RF-VA-01 | PDF, DOCX and TXT yield the same sentence and two citations. Scans require a replacement. | [Extraction](test/extraction.spec.ts), [temporary copies](test/database/temporary-drafts.db.ts) | Authorized upload and actual storage expiry |
| RF-VA-02 | Exact, ambiguous, absent and unavailable matches remain distinct. | [Lookup](test/references.spec.ts), [linked reviews](test/database/linked-reviews.db.ts) | AURA approval under A-03 |
| RF-VA-03 | Retraction, correction, no reported notice and unknown coverage remain distinct. | [Lookup](test/references.spec.ts), [report](test/review.spec.ts) | Review known publications with the group |
| RF-VA-04 | Proposed indicators are 75, 60, 35 and 20. Unknown records stay unscored. | [Lookup](test/references.spec.ts) | Ratify provisional indicators |
| RF-VA-05 | The report gives up to three comparison links or an empty list. A synthetic 40% claim yields a locator only for a matching sentence. Status and downloads leave support undetermined. | [Related works](test/review.spec.ts), [passages](test/passage.spec.ts), [warnings](test/exports.spec.ts) | Approve evidence rules and access under A-05 |
| RF-VA-06 | Basic APA 7 and IEEE preserve accents and source order. Unresolved entries are omitted with warnings. | [Exports](test/exports.spec.ts) | Reconcile APA edition, ordering and omissions with RefCheck |
| RNF-VA-01 | For both services, an owner succeeds, an expired session returns 401, a different account receives 404 and revocation returns 403. | [Access](test/access.spec.ts), [plans](test/database/plans.db.ts), [reviews](test/database/reviews.db.ts) | University sign-in and real delegated access under A-01 |
| RNF-VA-02 | Public metadata lookup was checked separately with a public DOI. Simulated outages cover fallback, partial results and failure. | [Provider logic](src/veritas/providers.ts), [lookup tests](test/references.spec.ts) | Production limits and approved access |
| RNF-VA-03 | UTF-8 report and two bibliography styles preserve names and accents. Premature exports return 409. | [Exports](test/exports.spec.ts), [reopened files](test/database/chat.db.ts) | Private downloads from the integrated chat |

## Cross-service checks

- [Contracts](test/contracts.spec.ts) validate the proposed operations and the three Group 1 events against both groups' examples.
- [Academic reads](test/academic-reader.spec.ts) limit the query fields and time spent on delegated GET requests. Timed tests cover batches of three, cancellation after a denial and an eight-second total limit. [Preview checks](test/syncacademia.spec.ts) cover fractional, zero and unknown weights, source versions and mapped changes.
- [Linked plans](test/database/linked-plans.db.ts) use two local HTTP providers. They check independent permissions, confirmation of both selections, changes before saving, cancellation, unchanged parent plans, replay during outages, withdrawal and manual recovery. The [offline example](examples/syncacademia.mjs) covers the proposed A-02 behavior.
- [RefCheck](test/refcheck.spec.ts) validates G2 operations, audit headers and pages against OpenAPI. [Linked jobs](test/database/linked-reviews.db.ts) test separate consent, identity, revision changes, early withdrawal, loss of a notification, independent recovery and idempotency. The [offline example](examples/demo.mjs) covers partial reuse and rejection of a new version.
- [Boomerang](test/boomerang.spec.ts) separates calendar suggestions from commitments. [Reader tests](test/tutoring-reader.spec.ts) cover both filters, pagination, conflicting states, stable ordering, equivalent time offsets and partial results.
- [Chat operations](test/database/chat.db.ts) call all seven aliases over loopback with individual permissions. They reopen an iCalendar file and three UTF-8 downloads. The shared chat and university identity remain pending. The [delegation diagnostic](examples/aura.mjs) checks the actual chat issuer separately from simulated confirmations.
- [Temporary drafts](test/database/temporary-drafts.db.ts) use private files to exercise successful and interrupted reservations, failure, timeout, restart and revocation. G3 releases only the job copy. Platform deletion still requires a live check.
- [Plan](test/database/plans.db.ts) and [review](test/database/reviews.db.ts) tests withdraw synthetic confirmations before the three write operations. Rejected requests leave no new rows or receipts. Authorized downloads need no confirmation. Platform cancellation and the shared chat remain unverified.
- [Receipts](test/database/receipts.db.ts) check concurrent retries, payload conflicts, rollback, expiration and owner-specific deletion.
- [Review jobs](test/database/reviews.db.ts) exercise one operation ID across reconnection, a five-second polling interval, a 300-second deadline, recovery, failure, revocation and seven-day retention.
- [Startup](test/startup.spec.ts) checks both modules and the default denial of private requests.

Platform authorization, source integrations and joint validation (INT-01, V-01 and V-02) remain open. The team must review `api/grupo3` before delivery to `develop`.
