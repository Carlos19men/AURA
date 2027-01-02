# Group 3 verification matrix

This maps the [18 original requirements](../../docs/REQUERIMIENTOS_GRUPO_3.md) to local checks. Use the [workspace commands](README.md) to repeat them. Links point to tests or the offline prototype. The A-03 bibliography rules are recorded in the [VeritasAcademia contract](../../contracts/grupo3/VERITAS.md). Provider fixtures, local database tests and prototype exercises do not establish acceptance in the shared AURA environment.

| ID | Observed result | Evidence | Still to verify |
|---|---|---|---|
| RF-CS-01 | One class splits 08:00–11:00 into two free hours. Overlaps are counted once. | [Availability](test/availability.spec.ts), [simulated agenda](test/syncacademia.spec.ts) | Authorized SyncAcademia data under A-02 |
| RF-CS-02 | A 25-minute minimum drops 20 minutes and keeps 25. | [Availability](test/availability.spec.ts) | Student-selected settings in chat |
| RF-CS-03 | Reviews use Monday and Wednesday before a Friday exam. | [Planner](test/planner.spec.ts) | Study with students |
| RF-CS-04 | With 30 assessments and 90 minutes available, the plan reports 2,320 minutes pending. One missed and one completed session leave 2,280 pending after the next 80 minutes are scheduled. | [Planner](test/planner.spec.ts), [HTTP and PostgreSQL](test/database/plans.db.ts) | Repeat in the shared chat with students |
| RF-CS-05 | Two 40-minute sessions fit a 90-minute window. Unequal 30- and 50-minute windows also fit 80 minutes. | [Planner](test/planner.spec.ts) | Validate the estimation rule |
| RF-CS-06 | A confirmed revision has its own ID. Missed work carries forward and the original stays accessible. | [Planner](test/planner.spec.ts), [HTTP plans](test/database/plans.db.ts) | Real confirmation and cancellation in chat |
| RF-CS-07 | A revised browser download imported into a separate calendar at 08:30–09:10 and 09:20–10:00 Caracas time. | [HTTP plans](test/database/plans.db.ts), [interactive checks](examples/interactive/check.mjs) | Import on the target device |
| RNF-CS-01 | Chrome supported keyboard creation, revision and cancellation. Eight input errors led back to the correct field. All six views fit at nine widths from 320 to 1440 CSS pixels. | [Browser demo](README.md#try-the-browser-demo) | Physical phone and student observation under V-01 |
| RNF-CS-02 | A private khal calendar imported and displayed both events with process networking denied. | [Calendar checks](test/database/plans.db.ts) | Airplane mode on the student's device |
| RF-VA-01 | PDF, DOCX and TXT yield the same sentence and two citations. Scans require a replacement. The rehearsal preserves the chat PDF after erasing the copy. | [Chat handoff](examples/interactive/aura-check.mjs), [Extraction](test/extraction.spec.ts), [temporary copies](test/database/temporary-drafts.db.ts) | Shared storage, temporary copy expiry and chat admission for DOCX and TXT |
| RF-VA-02 | A single candidate on a truncated page stays unresolved until uniquely confirmed. Contradictory identifiers stay ambiguous. | [Lookup](test/references.spec.ts), [linked reviews](test/database/linked-reviews.db.ts) | AURA approval under A-03 |
| RF-VA-03 | Retraction, correction, no reported notice and unknown coverage remain distinct. | [Lookup](test/references.spec.ts), [report](test/review.spec.ts) | Review known publications with the group |
| RF-VA-04 | Proposed indicators are 75, 60, 35 and 20. Unknown records stay unscored. | [Lookup](test/references.spec.ts) | Ratify provisional indicators |
| RF-VA-05 | The report gives up to three comparison links or an empty list. The local UI and report explain a 2025 vs. 2024 comparison. Neither bibliography includes the suggested work. The 40% claim stays undetermined. | [Related works](test/review.spec.ts), [passages](test/passage.spec.ts), [browser checks](examples/interactive/check.mjs) | Verify the shared chat renders the same rule. No live passage provider is required for this release. |
| RF-VA-06 | APA 7 orders by author, year and title. IEEE follows appearance. The exporter distinguishes unresolved counts, duplicate source positions and editorial notices in final order. | [Exports](test/exports.spec.ts) | Reopen the downloads with an authorized student under V-02 |
| RNF-VA-01 | For both services, an owner succeeds, an expired session returns 401, a different account receives 404 and revocation returns 403. | [Access](test/access.spec.ts), [plans](test/database/plans.db.ts), [reviews](test/database/reviews.db.ts) | University sign-in and real delegated access under A-01 |
| RNF-VA-02 | Six public Crossref records confirmed a correction, a retraction and two different works titled Editorial in 2021. A live timeout exercised the OpenAlex fallback. | [Public check](examples/check-public.mjs), [lookup tests](test/references.spec.ts) | Authorized drafts and university accounts under V-02 |
| RNF-VA-03 | Chrome reopened the report and both bibliographies. Editorial warnings use the final order after omissions. The public sample omits one entry. The RefCheck sample omits two. Premature exports return 409. | [Exports](test/exports.spec.ts), [interactive checks](examples/interactive/check.mjs) | Private downloads from the integrated chat |

## Cross-service checks

- [Contracts](test/contracts.spec.ts) validate the proposed operations and the three Group 1 events against both groups' examples.
- [Academic reads](test/academic-reader.spec.ts) limit the query fields and time spent on delegated GET requests. Timed tests cover batches of three, cancellation after a denial and an eight-second total limit. [Preview checks](test/syncacademia.spec.ts) cover fractional, zero and unknown weights, source versions and mapped changes.
- [Linked plans](test/database/linked-plans.db.ts) use two local HTTP providers. They check independent permissions, confirmation of both selections, changes before saving, cancellation, unchanged parent plans, replay during outages, withdrawal and manual recovery. The [offline example](examples/syncacademia.mjs) covers the proposed A-02 behavior.
- [RefCheck](test/refcheck.spec.ts) validates G2 operations, audit headers and pages against OpenAPI. [Linked jobs](test/database/linked-reviews.db.ts) test separate consent, identity, revision changes, early withdrawal, loss of a notification, independent recovery and idempotency. The [offline example](examples/demo.mjs) covers partial reuse and rejection of a new version.
- [Boomerang](test/boomerang.spec.ts) separates calendar suggestions from commitments. [Reader tests](test/tutoring-reader.spec.ts) cover both filters, pagination, conflicting states, stable ordering, equivalent time offsets and partial results.
- [Chat operations](test/database/chat.db.ts) call all seven aliases over loopback with individual permissions. They reopen an iCalendar file and three UTF-8 downloads. The shared chat and university identity remain pending. With G3 audiences enabled, the [rehearsal](README.md#chat-confirmation-rehearsal-a-01-int-01) exercises chat sessions and confirmations, including pending, rejected, altered and replayed requests. The [diagnostic](examples/aura.mjs) checks issuer support independently.
- [Temporary drafts](test/database/temporary-drafts.db.ts) use private files to exercise successful and interrupted reservations, failure, timeout, restart and revocation. The [local adapter test](examples/interactive/check.mjs) advances a controlled clock to the ten-minute limit, denies a late read and clears the copy even when the cleanup callback is delayed. Platform deletion still requires a live check.
- [Plan](test/database/plans.db.ts) and [review](test/database/reviews.db.ts) tests withdraw synthetic confirmations before the three write operations. Rejected requests leave no new rows or receipts. Authorized downloads need no confirmation. Platform cancellation and the shared chat remain unverified.
- [Receipts](test/database/receipts.db.ts) check concurrent retries, payload conflicts, rollback, expiration and owner-specific deletion.
- [Review jobs](test/database/reviews.db.ts) exercise one operation ID across reconnection, a five-second polling interval, a 300-second deadline, recovery, failure, revocation and seven-day retention.
- [Startup](test/startup.spec.ts) checks both modules and the default denial of private requests.

## Shared chat rehearsal

Proposed for A-01 and INT-01. Platform integrates the six [chat views](../../docs/FLUJOS_GRUPO_3.md) and binds the university session, conversation and confirmations to the student. G3 supplies the operations in [ChronoStudy](../../contracts/grupo3/CHRONOSTUDY.md) and [VeritasAcademia](../../contracts/grupo3/VERITAS.md). Confirm the integration contact, hosts, delegation verifier, revocation delivery and storage adapter with Platform. Run the following cases with two authorized accounts and a synthetic draft. Record status, timing and outcome without identifiers, tokens or document contents.

| View | Chat action | Expected G3 observation |
|---|---|---|
| 01 · Availability | Cancel before approval, then confirm the exact schedule twice with the same key. | No write on cancel. One plan on replay of `chronostudy_create`. |
| 02 · Plan | Open the selected version and its calendar with each account. | `chronostudy_read` and `chronostudy_export` serve the owner only. The other account receives 404. |
| 03 · Revision | Discard an adjustment, then confirm a new end time for the original plan. | `chronostudy_revise` returns a new ID. Both versions remain readable. |
| 04 · Draft | Pass the private upload reference, format and explicit approval. | `veritas_audit` accepts one job. Storage reserves an owner-specific copy and schedules deletion before acknowledgement. |
| 05 · Progress | Disconnect and reopen the conversation. | `veritas_status` follows the same job every five seconds. Verify a 300-second bound including queue time. |
| 06 · Report | Inspect omissions, compare a claim and a reference, and reopen the three downloads. | `veritas_export` requires current read permission. A suggested work is not automatically cited. |

Cancel each of the three writes before dispatch. Reject altered or revoked approvals. Reads and downloads require no additional confirmation. Check release of the temporary copy at termination and deletion by ten minutes even if G3 stops. Preserve the student's source. Revoke access during processing, then check that the status and downloads are inaccessible. Verify seven-day expiry for completed reports and thirty-day expiry for plans.

Platform authorization, source integrations and joint validation (INT-01, V-01 and V-02) remain open. The team must review `api/grupo3` before delivery to `develop`.
