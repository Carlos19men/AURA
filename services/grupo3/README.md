# AURA · Group 3

One NestJS workspace hosts [ChronoStudy](../../contracts/grupo3/CHRONOSTUDY.md) and [VeritasAcademia](../../contracts/grupo3/VERITAS.md). The seven private operations use the proposed schemas in [contracts/grupo3](../../contracts/grupo3). The platform, storage and academic schedule connections are pending approval. The default server rejects private requests with HTTP 401.

## Run the offline demonstration

Use Node.js 24 and npm 10 or later. The local baseline used Node.js 24.21, npm 11.19, TypeScript 6.0.3, NestJS 12.6.3, Prisma 6.19.3 and PostgreSQL 17.12. The team still needs to confirm these versions. Run the commands at the repository root in a fresh checkout.

```sh
npm ci --workspace grupo3-api
npm run build -w grupo3-api
npm run demo -w grupo3-api
npm run typecheck -w grupo3-api
npm test -w grupo3-api
```

The build generates the local Prisma client. The demonstration uses the contract clock, a synthetic draft and in-memory metadata. It needs no database, account or network after installation. Expect 80 minutes pending for a full schedule, then two 40-minute sessions separated by a 10-minute break. Veritas simulates a failed lookup followed by two matches. All example publications are fictional.

The default test suite includes `npm run test:contracts -w grupo3-api`. This command can run separately to check the seven operations and three proposed SyncAcademia messages. The tests exercise missing fields in memory. The [interactive prototype](../../docs/BOCETOS_GRUPO_3.html) runs independently of the server.

## Run with PostgreSQL

Use a disposable database owned by Group 3. Copy [.env.example](.env.example) to `services/grupo3/.env` and set `DATABASE_URL` for that database with `schema=grupo3`. Keep local credentials out of source control. Retain the repository layout at runtime because the validators read the checked-in schemas.

```sh
npm run db:migrate -w grupo3-api
npm start -w grupo3-api
```

The process listens on `127.0.0.1`, port 3003 by default. `GET /health` returns `{"status":"ok"}` when the application starts. This endpoint does not test external connectivity.

For the HTTP and persistence tests, set `AURA_G3_TEST_DATABASE_URL` in the shell to a **separate disposable database** named `aura_g3_test` with `?schema=grupo3`. The tests create and delete synthetic rows, exercise expiration cleanup and replace platform and document access only inside the test server.

```sh
DATABASE_URL="$AURA_G3_TEST_DATABASE_URL" npm run db:migrate -w grupo3-api
npm run test:db -w grupo3-api
```

## Behavior and limits

- **Planning.** The manual path merges overlapping commitments and schedules backwards from deadlines. The provisional estimate in minutes is `max(minimum, 5 × round((20 + weightPercent × (difficulty + 5 − mastery) / 2) / 5))`. A 20% assessment at difficulty 3 and mastery 2 gives 80 minutes. Raising mastery to 4 gives 60. This heuristic still needs evaluation with students. The calendar is an iCalendar snapshot. Later revisions require another import.
- **Review.** A confirmed audit queues a document reference in PostgreSQL. The worker starts only with an enabled document adapter. While waiting, poll the returned URL every five seconds. The maximum proposed time is 300 seconds including queue time. The worker clears its temporary buffer and drops the reference on termination. Text extraction uses selectable PDF text, DOCX or UTF-8 TXT, up to 10 MiB, 100 citations and 200 candidate claims. Scans need a text version.
- **Evidence.** A recognizable digital object identifier (DOI) or a parsed title and year can be queried. Unparseable entries are omitted with a warning. [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) and [OpenAlex](https://help.openalex.org/api/) supply metadata. Publication type, [notices](https://www.crossref.org/documentation/retrieve-metadata/retraction-watch/) and related works cannot establish support for a claim. The report explicitly leaves support undetermined. APA 7 and IEEE exports are basic plain-text formats. They preserve source order, omit incomplete or unresolved records and use the saved result.
- **Privacy.** The platform adapter must verify identity, delegation, permissions, confirmation and revocations. No student ID from the input grants access. Verified revocation interrupts active audits and removes the owner's records. A registered revocation adapter also enables the expiration sweep. Plans live for 30 days, finished reviews for seven days and write receipts for 24 hours. The local rate cap is 30 requests per student per service per minute within one process.
- **Integration.** A-01 covers credentials, chat, storage and the lifecycle of downloads. A-02 covers SyncAcademia and its time budget, identifiers, weights and subscriptions. The isolated simulator in `test/syncacademia.spec.ts` uses the Group 1 schemas and in-memory deduplication. The live linked path returns 503. A-03 and A-05 cover RefCheck ownership and passage-level evidence. A-04 covers optional tutoring availability. These integrations remain disabled.

See the [verification matrix](VERIFICATION.md) for evidence and remaining validation.
