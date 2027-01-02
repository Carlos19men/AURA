# AURA · Group 3

One NestJS workspace hosts [ChronoStudy](../../contracts/grupo3/CHRONOSTUDY.md) and [VeritasAcademia](../../contracts/grupo3/VERITAS.md). The seven private operations use the proposed schemas in [contracts/grupo3](../../contracts/grupo3). The platform, storage and academic schedule connections are pending approval. The default server rejects private requests with HTTP 401.

## Try the browser demo

Use Node.js 24.15 or later in the 24.x series, npm 10 or later and PostgreSQL server tools. Run `npm ci --workspace grupo3-api` once from the repository root. Set `PG_BIN` to the PostgreSQL bin directory if the tools are outside your path.

```sh
bash services/grupo3/examples/interactive/run.sh
```

Open [AURA on this computer](http://127.0.0.1:4313/). The launcher builds G3, migrates a disposable PostgreSQL cluster on a private Unix socket and runs the seven operations on loopback. Each browser gets its own demonstration identity. Ctrl+C stops the service and removes the temporary database. Downloaded copies remain on disk. Append `--test` to the command to run the [integration checks](examples/interactive/check.mjs) in a fresh cluster.

- **ChronoStudy** covers one evaluation, one study window and an optional class in Caracas time. Enter 12.5 as the manual weight and use *Ir al campo* to correct it to 20. Change the end time to 09:30 to leave 30 minutes pending. Save, revise to 10:00 and compare the original. Under *Opciones de estudio*, the optional Boomerang example reserves 09:00–10:00 and leaves 50 minutes pending.
- **VeritasAcademia** accepts editable text or an authorized PDF with text, DOCX or UTF-8 TXT. Confirm the example, reopen the job from *Historial* and download the report and both bibliographies. Check the comparison between 2025 and 2024. The suggested study stays out of the bibliography and the 40% claim remains unverified. The optional RefCheck example applies only to the unchanged sample. It includes one verified reference and omits two.
- **Public records** are available from *Probar el caso de PLOS ONE*. The [sample](examples/interactive/sample.js) includes a [correction](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0316292), a [retraction](https://journals.plos.org/plosone/article?id=10.1371/journal.pone.0310195) and an ambiguous title. Both bibliography downloads identify the affected entries in export order and omit the ambiguous one.
- **Recovery** starts with a blank form under *Nueva revisión* or *Ingresar borrador*. Paste the text again or choose the file and grant fresh approval. *Restablecer ejemplo* loads the fictional draft. If no reference matches uniquely, the report remains available and the page explains why the bibliography is empty.

The browser uses the real planner, extraction, queue and exporters. The [local adapters](examples/interactive/local.mjs) replace university sign-in, confirmations, file storage and provider calls. [Group 2 responses](examples/interactive/examples-g2.mjs) are fictional. The catalogue combines fixtures with selected Crossref fields captured on 29 December 2026. The browser demo makes no external lookups. Following a publisher link opens the notice outside AURA. The shared chat, university access and support for a claim require separate verification.

### Check the public example

After building G3, optionally run `node services/grupo3/examples/check-public.mjs` from the repository root. This [separate network check](examples/check-public.mjs) fetches six fixed public identifiers from Crossref. It verifies both directions of each notice and compares two 2021 editorials. It accepts no draft, requires no key and leaves the saved example unchanged.

For title and year searches, a single exact result on an incomplete page cannot identify a work. The service tries a [title search](https://help.openalex.org/api/searching/) with the second provider. Conflicting candidates stay ambiguous. An incomplete lookup with no unique confirmation produces a partial result and asks for the DOI. A complete failure of both providers still fails the review. Bibliography warnings use positions after omissions and stay separate from the API's plain-text citations.

## Run the offline demonstration

Use Node.js 24.15 or later in the 24.x series and npm 10 or later. The local baseline used Node.js 24.21, npm 11.19, TypeScript 6.0.3, NestJS 12.6.3 and Prisma 6.19.3. The shared environment uses PostgreSQL 17. For isolated tests, PostgreSQL 18.4 is a verified alternative. Fresh clusters on 17.12 and 18.4 applied the same three migrations and passed the same 61 database tests. This comparison covers new databases only. Run the commands at the repository root in a fresh checkout.

```sh
npm ci --workspace grupo3-api
npm run build -w grupo3-api
npm run demo -w grupo3-api
npm run demo:syncacademia -w grupo3-api
npm run typecheck -w grupo3-api
npm test -w grupo3-api
```

The build generates the local Prisma client. The demonstration uses the contract clock, a synthetic draft and in-memory metadata. It needs no database, account or network after installation. Expect 80 minutes pending for a full schedule, then two 40-minute sessions separated by a 10-minute break. Veritas simulates a failed lookup followed by two matches. The optional RefCheck example links one of two works, reports a correction and stops when the audit version changes. All example publications are fictional.

The default test suite includes `npm run test:contracts -w grupo3-api`. This command can run separately to check the seven operations and three proposed SyncAcademia messages. The tests exercise missing fields in memory. The [interactive prototype](../../docs/BOCETOS_GRUPO_3.html) runs independently of the server.

### AURA delegation check (A-01)

After the G3 build, point `AURA` at a separate, trusted build of [CHAT-10](https://github.com/Carlos19men/AURA/commit/10f1088d5efb0841108492ba67bf3ae94f48c49e) with `chat-api` and `grupo1-api` compiled. The [diagnostic](examples/aura.mjs) uses their issuer and verifier, an in-memory test key and a synthetic user.

```sh
node services/grupo3/examples/aura.mjs \
  "$AURA/apps/chat-api/dist/auth/application/delegated-identity.service.js" \
  "$AURA/services/grupo1-api/dist/common/auth/delegated-token.verifier.js"
```

At that revision both G1 controls passed. The issuer rejected `g3.chronostudy`, `g3.veritas`, `g2.refcheck` and `g2.boomerang` with `DELEGATED_AUDIENCE_INVALID`. The diagnostic reports how many G3 operations reach authorization. A signed credential alone cannot confirm a write. [Access](src/shared/access.ts) selects the expected audience from the operation and rechecks session validity after confirmation. AURA must supply the verifier, independent provider grants, confirmation lookup and revocation delivery before activation. Never forward a G3 token to G1 or G2.

#### Chat confirmation rehearsal (A-01, INT-01)

Use a separate trusted checkout without environment files. It needs the generated Prisma client for chat, both compiled services above and an issuer that accepts the G3 audiences and scopes. The unmodified issuer in [develop 40eae61](https://github.com/Carlos19men/AURA/commit/40eae6130efd095afed914f995f3c18416ceaa6a) does not meet that prerequisite. The diagnostic above can check it before the rehearsal.

```sh
bash services/grupo3/examples/interactive/run.sh --aura-test "$AURA"
```

The [rehearsal](examples/interactive/aura-check.mjs) runs on loopback with two synthetic students, fresh PostgreSQL databases and an ephemeral signing key. The chat issues the sessions, delegations and pending, approved or rejected confirmations. G3 supplies the authenticated owner, operation, target, payload and idempotency key to the [test adapter](examples/interactive/aura-chat.mjs). It verifies the signed credential and asks chat to verify the canonical hash of `{ target, body }` under version `v1`. The target is the parent plan ID for a revision and the empty string otherwise. Neither a caller-supplied owner nor an approval ID alone authorizes an operation.

All seven operations run over HTTP. The checks cover rejected writes, changed inputs, retries, private downloads without a second confirmation, session termination and deletion. The student uploads the [sample PDF](test/fixtures/review.pdf) to chat. A second account receives 404. The test client hands a private copy to Veritas and checks that the original remains byte-for-byte identical after extraction. The fixture simulates sign-in, the copy handoff, the revocation notification, catalog responses and elapsed retention time. The production server keeps its default access policy. Shared deployment, document lifetimes and live delivery of revocations require Platform approval.

The chat upload route at `40eae61` returned 201 for the text PDF and 415 for the [DOCX](test/fixtures/review.docx) and [TXT](test/fixtures/review.txt) samples. All three work in the independent G3 demo. Keep the student's original in chat and release only the extraction copy. A production handoff must bind that copy to the student, job, purpose and deletion deadline. Never forward the session cookie to G3.

### SyncAcademia simulation

The [offline example](examples/syncacademia.mjs) uses synthetic Group 1 responses and a fixed clock. It calculates a preview and checks a changed deadline without saving a plan. At difficulty 3, mastery 2 and a minimum of 25 minutes, 12.5% gives 60 minutes and 0% gives 25. An unknown weight stays pending. A personal estimate affects only this preview. If every weight is unknown and none is estimated, the result contains no plan.

The [linked tests](test/database/linked-plans.db.ts) use a loopback HTTP server and a synthetic delegation. The default server has no academic provider. Public requests still require integer weights from 1 to 100 under the [current contract](../../contracts/grupo3/CHRONOSTUDY.md).

- A preview reuses evaluations in the agenda and looks up missing IDs. Creating or revising a linked plan checks the agenda and every selected evaluation again. The simulated platform binds confirmation to the exact input and the academic versions. Conflicts require a fresh confirmation. The provisional budget is three seconds per request and eight seconds for all reads. After the agenda, up to three evaluations run in parallel. Each batch keeps selection order. A failed read cancels the batch and stops further requests. Four simulated reads of 2,999 ms take 5,998 ms. Slower or larger sets can still exceed the budget and require a separate decision to use manual entry.
- A mapped change adds a warning to the affected plan and calendar. Neither operation contacts G1 or modifies sessions. The simulated evaluation event uses a verified mapping and assumes comparable resource and evaluation versions. Load and calendar notices apply to a verified student and period. Notices live in memory and are cleared on revocation. Recalculation always reads G1 again, including after a restart.
- In the [G1 build from develop](https://github.com/Carlos19men/AURA/tree/40eae6130efd095afed914f995f3c18416ceaa6a/services/grupo1-api), the delegated agenda matched OpenAPI with one class and weights of 12.5, 0, null and 20. A second student saw none of those items. All four detail requests to `GET /api/v1/syncacademia/evaluaciones/{evaluationId}` returned `404 Cannot GET` for IDs from that agenda. G3 blocked the linked save. Offer manual entry until G1 can revalidate the selected IDs.
- A-02 still requires agreement on identifiers, period membership, dates, permissions, weights, event transport and recovery after missed notices.

### Group 2 coordination

On 2026-12-22, Group 2 accepted the division of responsibilities and optional reuse. Both services in Group 3 keep their independent workflows. The following checks run locally with synthetic data.

```sh
npm test -w grupo3-api -- test/refcheck.spec.ts test/passage.spec.ts test/boomerang.spec.ts test/tutoring-reader.spec.ts
```

**RefCheck and VeritasAcademia (A-03, VA-07).** [RefCheck](../../contracts/grupo2/REFCHECK.md) owns reference metadata and citation consistency. Each service exports its own bibliography. VeritasAcademia examines academic claims, checks current notices and proposes related work. Matching a digital object identifier (DOI) does not establish support for a claim.

The public `Draft` stays unchanged. For an independent review AURA omits `refCheck`. To reuse a specific audit the trusted [confirmation](src/shared/access.ts) includes `refCheck: { auditId, version }`. The session needs `veritas:audit` and `refcheck:read`. Only a fingerprint of that selection reaches the queue. A missing adapter rejects a linked submission before reserving a file. Replaying a committed submission returns the existing job.

1. AURA supplies `RefCheck.forStudent` and a [reader](src/veritas/refcheck.ts) bound to one student and the approved revision. Its resolver checks the student, draft, scope, purpose, expiry and revocation. Its transport provides the G2 origin and delegated credential. G2 receives operation and audit IDs and page parameters. The draft stays with G3.
2. The [worker](src/veritas/queue.ts) requires a successful, unexpired G2 operation pointing to the audit. It checks the owner and revision around pages of up to 50 references, then again after metadata lookup. It refreshes consent at both boundaries. Each G2 request has a three-second limit. Only unique, verified DOIs without discrepancies can trigger external metadata lookups.
3. A missing or manually populated UCAB catalog yields a partial report with a warning. A changed revision, withdrawn permission, expired proof or unavailable audit stops reuse. A failed link returns `CONFIRM_INDEPENDENT_REVIEW`. An independent retry needs a new confirmation and idempotency key. A draft without citations requires no provider calls.

[The agreed G2 and G3 lifetime rule](https://github.com/Carlos19men/AURA/pull/36#issuecomment-8190270300) uses the earliest expiry of the original grant, the completion proof and the audit. RefCheck currently retains the completed operation for seven days and the audit for 90. G3 uses the returned deadlines and interrupts pending reads at expiry. A newer grant cannot extend an in-flight review. At the seven-day boundary G2 returned 404 for the operation and 200 for the audit. G3 stopped reuse. Production approval and any longer-lived platform receipt remain open.

G3 adopted the [G2 bibliography proposal](https://github.com/Carlos19men/AURA/blob/52c49349619b233b7497722d441f506c9a622828/services/grupo2/DECISIONES.md) on 2 January 2027. APA 7 sorts by author, year and title. IEEE follows the first occurrence. RefCheck retains unresolved entries as `as_written`. [VeritasAcademia](test/exports.spec.ts) counts unresolved or incomplete omissions. It lists the positions of duplicates by normalized work identifier separately. Corrections and retractions refer to the final bibliography positions. The report retains its original findings.

**Evidence rule (A-05).** The [synthetic example](test/passage.spec.ts) compares 50 and 70 correct answers, a 40% relative increase. An explicit numbered citation must identify a single verified DOI with no reported notice. An authorized reader must return the same work, a locator and the complete sentence. A literal match yields a locator for human review. Title and year alone, a changed percentage, a repeated identifier or a missing passage leave support undetermined. No passage text is saved. G3 keeps assessment with the reader. The same evidence rule appears in the chat warning and the text report. The public schema has no passage text, location or automated verdict. Platform review remains separate.

**Boomerang and ChronoStudy (A-04).** AURA can include tutoring in a manual or SyncAcademia plan. The student confirms the original schedule and the [preview](src/chronostudy/boomerang.ts) together. The trusted confirmation carries the preview's `tutoringStamp` as a separate field. The public request body stays unchanged.

- AURA resolves effective permissions from independent delegations for the same student. [Boomerang.forStudent](src/chronostudy/boomerang-reader.ts) supplies a revocable `boomerang:read` grant and a transport bound to G2. Without a tutoring selection, G3 makes no Boomerang request.
- [Creation and revision](src/chronostudy/plans.controller.ts) reread availability and the paginated `confirmed` and `scheduled` exchange lists. Calendar windows suggest study times. Only committed sessions block them. A changed selection returns `409 RECONFIRM_TUTORING`. Missing or partial results and the five-second timeout allow a separately confirmed manual plan.
- G3 stores the original personal commitments. It excludes names, meeting links and exchange records. A confirmed revision can release a cancelled session without changing the previous plan. A committed retry skips both providers. Tutoring uses a 14-day range within the usual 31-day planning horizon.

[G2 revision 52c4934](https://github.com/Carlos19men/AURA/blob/52c49349619b233b7497722d441f506c9a622828/services/grupo2/README.md#casos-para-el-grupo-3) served both exchange filters over local HTTP. In a separate local trial, the G2 server ran in integrated mode with synthetic students. The proposed chat issuer supplied fresh, service-specific read credentials for RefCheck operations, audit details, reference pages and both Boomerang exchange filters. G2 refused G3 credentials with 401 and hid the audit from a second authorized student with 404.

The A-04 trial used a synthetic calendar and cancellation transactions in a disposable G2 database. Both changes required a fresh approval and preserved personal commitments. The real local availability route returned partial coverage. Live Google Calendar, the cancellation endpoint and Platform grants remain open.

## Run with PostgreSQL

Use a disposable database owned by Group 3. Copy [.env.example](.env.example) to `services/grupo3/.env` and set `DATABASE_URL` for that database with `schema=grupo3`. Keep local credentials out of source control. Retain the repository layout at runtime because the validators read the checked-in schemas.

```sh
npm run db:migrate -w grupo3-api
npm start -w grupo3-api
```

The process listens on `127.0.0.1`, port 3003 by default. `GET /health` returns `{"status":"ok"}` when the application starts. This endpoint does not test external connectivity.

For the HTTP and persistence tests, set `AURA_G3_TEST_DATABASE_URL` in the shell to a **separate disposable database** named `aura_g3_test` with `?schema=grupo3`. The tests create and delete synthetic rows, exercise expiration cleanup and replace platform, document and academic access only inside the test server.

```sh
DATABASE_URL="$AURA_G3_TEST_DATABASE_URL" npm run db:migrate -w grupo3-api
npm run test:db -w grupo3-api
```

## Behavior and limits

- **Planning.** The manual path merges overlapping commitments and schedules backwards from deadlines. The provisional estimate in minutes is `max(minimum, 5 × round((20 + weightPercent × (difficulty + 5 − mastery) / 2) / 5))`. A 20% assessment at difficulty 3 and mastery 2 gives 80 minutes. Raising mastery to 4 gives 60. This heuristic still needs evaluation with students. The calendar is an iCalendar snapshot. Later revisions require another import.
- **Review.** A confirmed audit queues a document reference in PostgreSQL. The worker starts only with an enabled document adapter. While waiting, poll the returned URL every five seconds. The maximum proposed time is 300 seconds including queue time. The worker clears its buffer, document reference and selection on termination. Text extraction uses selectable PDF text, DOCX or UTF-8 TXT, up to 10 MiB, 100 citations and 200 candidate claims. Scans need a text version.
- **Temporary files.** [Documents](src/veritas/documents.ts) reserves a private copy per job. Storage must arrange automatic deletion within ten minutes before acknowledging a reservation. Reads must recheck ownership. Release is idempotent and scoped to the owner and job. G3 requests it after termination, rejection, revocation or timeout. The student's original stays untouched. The platform must enforce expiry even if G3 stops.
- **Evidence.** A recognizable digital object identifier (DOI) or a parsed title and year can be queried. Unparseable entries are omitted with a warning. [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) and [OpenAlex](https://help.openalex.org/api/) supply metadata. Publication type, [notices](https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/) and related works cannot establish support for a claim. Status and downloads leave support undetermined when claims need a passage. APA 7 and IEEE exports are basic plain-text formats. Both use saved records, omit incomplete entries and follow the A-03 ordering and duplicate rules.
- **Privacy.** The platform adapter must verify identity, delegation, permissions, confirmation and revocations. No student ID from the input grants access. Verified revocation interrupts active audits and academic reads and removes the owner's records. A registered revocation adapter also enables the expiration sweep. Plans live for 30 days, finished reviews for seven days and write receipts for 24 hours. The local rate cap is 30 requests per student per service per minute within one process.
- **Integration.** A-01 covers credentials, chat, storage and the lifecycle of downloads. A-02 covers the [SyncAcademia simulation](#syncacademia-simulation). Linked writes return 503 when platform access is verified but the academic provider is absent. See [Group 2 coordination](#group-2-coordination) for A-03 and A-04. A-05 covers passage-level evidence. Live integrations remain disabled.

See the [verification matrix](VERIFICATION.md) for evidence and remaining validation.
