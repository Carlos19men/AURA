# AURA · Group 3

One NestJS workspace hosts [ChronoStudy](../../contracts/grupo3/CHRONOSTUDY.md) and [VeritasAcademia](../../contracts/grupo3/VERITAS.md). The seven private operations use the proposed schemas in [contracts/grupo3](../../contracts/grupo3). The platform, storage and academic schedule connections are pending approval. The default server rejects private requests with HTTP 401.

## Run the offline demonstration

Use Node.js 24 and npm 10 or later. The local baseline used Node.js 24.21, npm 11.19, TypeScript 6.0.3, NestJS 12.6.3, Prisma 6.19.3 and PostgreSQL 17.12. The team still needs to confirm these versions. Run the commands at the repository root in a fresh checkout.

```sh
npm ci --workspace grupo3-api
npm run build -w grupo3-api
npm run demo -w grupo3-api
npm run demo:syncacademia -w grupo3-api
npm run typecheck -w grupo3-api
npm test -w grupo3-api
```

The build generates the local Prisma client. The demonstration uses the contract clock, a synthetic draft and in-memory metadata. It needs no database, account or network after installation. Expect 80 minutes pending for a full schedule, then two 40-minute sessions separated by a 10-minute break. Veritas simulates a failed lookup followed by two matches. All example publications are fictional.

The default test suite includes `npm run test:contracts -w grupo3-api`. This command can run separately to check the seven operations and three proposed SyncAcademia messages. The tests exercise missing fields in memory. The [interactive prototype](../../docs/BOCETOS_GRUPO_3.html) runs independently of the server.

### SyncAcademia simulation

The [offline example](examples/syncacademia.mjs) uses synthetic Group 1 responses and a fixed clock. It calculates a preview and checks a changed deadline without saving a plan. At difficulty 3, mastery 2 and a minimum of 25 minutes, 12.5% gives 60 minutes and 0% gives 25. An unknown weight stays pending. A personal estimate affects only this preview. If every weight is unknown and none is estimated, the result contains no plan.

The [linked tests](test/database/linked-plans.db.ts) use a loopback HTTP server and a synthetic delegation. The default server has no academic provider. Public requests still require integer weights from 1 to 100 under the [current contract](../../contracts/grupo3/CHRONOSTUDY.md).

- A preview reuses evaluations in the agenda and looks up missing IDs. Creating or revising a linked plan checks the agenda and every selected evaluation again. The simulated platform binds confirmation to the exact input and the academic versions. Conflicts require a fresh confirmation. The provisional budget is three seconds per request and eight seconds for all reads. After the agenda, up to three evaluations run in parallel. Each batch keeps selection order. A failed read cancels the batch and stops further requests. Four simulated reads of 2,999 ms take 5,998 ms. Slower or larger sets can still exceed the budget and require a separate decision to use manual entry.
- A mapped change adds a warning to the affected plan and calendar. Neither operation contacts G1 or modifies sessions. The simulated evaluation event uses a verified mapping and assumes comparable resource and evaluation versions. Load and calendar notices apply to a verified student and period. Notices live in memory and are cleared on revocation. Recalculation always reads G1 again, including after a restart.
- A-01 and A-02 still require delegated access, period membership, shared identifiers, live responses and agreement on weights. Subscription authorization, event transport and missed-event recovery remain open.

### Group 2 coordination

On 2026-12-22, Group 2 accepted the division of responsibilities and optional reuse. Both services in Group 3 keep their independent workflows. The following checks run locally with synthetic data.

```sh
npm test -w grupo3-api -- test/refcheck.spec.ts test/passage.spec.ts test/boomerang.spec.ts
```

**RefCheck and VeritasAcademia (A-03, VA-07).** [RefCheck](../../contracts/grupo2/REFCHECK.md) owns reference metadata, citation consistency and bibliography generation. VeritasAcademia examines academic claims, checks current notices and proposes related work. Matching a digital object identifier (DOI) does not establish support for a claim.

The [simulation](src/veritas/refcheck.ts) models AURA obtaining explicit consent for a completed audit owned by the student and a specific draft. Only the audit ID and page parameters go to RefCheck. The [loopback test](test/refcheck.spec.ts) reads the audit before and after pagination, with a three-second limit per request. The opt-in review checks the version again after looking up current notices. Revocation interrupts the lookup. A unique verified DOI, reference and audit IDs, versions, source and retrieval time are sufficient for the handoff. Ambiguous entries are skipped. A denied, expired, modified or unavailable audit, or no usable match, requires a new decision before an independent review. No new audit starts automatically.

The platform still needs to approve the handoff. Public `Draft` input stays unchanged. The [export test](test/exports.spec.ts) uses Pérez, an unresolved item and Díaz in that order. G3 keeps Pérez before Díaz in APA 7 and IEEE and warns about the omission. RefCheck specifies alphabetical APA, input order for IEEE and an `as_written` option. Its `apa` style does not yet specify an edition. Agree on edition, ordering and omissions before routing an export to G2.

**Passage experiment (A-05).** The [synthetic example](test/passage.spec.ts) compares 50 and 70 correct answers, a 40% relative increase. An explicit numbered citation must identify a single verified DOI with no reported notice. An authorized reader must return the same work, a locator and the complete sentence. A literal match yields a locator for human review. Title and year alone, a changed percentage, a repeated identifier or a missing passage leave support undetermined. No passage text is saved. The experiment cannot establish scientific support and remains outside the public report pending joint review.

**Boomerang and ChronoStudy (A-04).** [Boomerang](../../contracts/grupo2/BOOMERANG.md) handles tutoring. ChronoStudy plans individual study. Boomerang filters calendar availability by campus hours and tutoring duration. The [local simulation](src/chronostudy/boomerang.ts) treats those windows as optional suggestions. Only confirmed or scheduled sessions block time. A five-second timeout or a revoked grant stops the read. The [combined plan test](test/database/linked-plans.db.ts) retains only occupied intervals inside the selected windows for confirmation. An academic class and a tutoring session leave 30 of 80 minutes available. After cancellation, a fresh read from the original personal schedule and a new confirmation recover all 80 minutes. The parent plan remains unchanged. Boomerang's proposed 14-day range leaves the manual 31-day planning horizon unchanged.

The repository has no Boomerang OpenAPI file. The simulation separates free windows from confirmed exchanges. It never infers bookings from gaps in the calendar response. Agree on the wire format, delegated permissions, cancellation delivery and refresh rules before enabling it.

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
- **Review.** A confirmed audit queues a document reference in PostgreSQL. The worker starts only with an enabled document adapter. While waiting, poll the returned URL every five seconds. The maximum proposed time is 300 seconds including queue time. The worker clears its temporary buffer and drops the reference on termination. Text extraction uses selectable PDF text, DOCX or UTF-8 TXT, up to 10 MiB, 100 citations and 200 candidate claims. Scans need a text version.
- **Evidence.** A recognizable digital object identifier (DOI) or a parsed title and year can be queried. Unparseable entries are omitted with a warning. [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) and [OpenAlex](https://help.openalex.org/api/) supply metadata. Publication type, [notices](https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/) and related works cannot establish support for a claim. The report explicitly leaves support undetermined. APA 7 and IEEE exports are basic plain-text formats. They preserve source order, omit incomplete or unresolved records and use the saved result.
- **Privacy.** The platform adapter must verify identity, delegation, permissions, confirmation and revocations. No student ID from the input grants access. Verified revocation interrupts active audits and academic reads and removes the owner's records. A registered revocation adapter also enables the expiration sweep. Plans live for 30 days, finished reviews for seven days and write receipts for 24 hours. The local rate cap is 30 requests per student per service per minute within one process.
- **Integration.** A-01 covers credentials, chat, storage and the lifecycle of downloads. A-02 covers the [SyncAcademia simulation](#syncacademia-simulation). Linked writes return 503 when platform access is verified but the academic provider is absent. See [Group 2 coordination](#group-2-coordination) for A-03 and A-04. A-05 covers passage-level evidence. Live integrations remain disabled.

See the [verification matrix](VERIFICATION.md) for evidence and remaining validation.
