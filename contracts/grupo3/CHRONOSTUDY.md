# ChronoStudy UCAB · Public interface

## 1. Identification

Group 3 · `g3.chronostudy` · 0.1.1 · Proposed interface for review under framework 0.1. Technical lead, deputy and environment hosts await assignment. Base path `/api/v1/chronostudy` on the central integration host over HTTPS. Local HTTP only in isolated development.

[OpenAPI 3.1.1](chronostudy.openapi.json) · [Group messaging contract 3.0.0](grupo3.asyncapi.json)

## 2. Scope and ownership

RF-CS-01 through RF-CS-02. The student supplies concrete weekly commitments and candidate study windows, expanded by the client for up to 31 days. Use offset timestamps and half-open intervals. Reject reversed intervals, duplicate assessment IDs or missing weights with 422. Subtract the union of busy blocks from windows, merge overlaps and discard gaps shorter than minimumMinutes. Free time is relative to disclosed commitments only.

RF-CS-03 through RF-CS-05. Allocate spaced reviews backwards from each deadline within free time, never in the past or across another session. Estimate minutes from grade weight, difficulty (1 easy to 5 hard) and mastery (0 unknown to 5 mastered). Require a 10 minute break between sessions and cap each at 50 minutes. Report residual minutes per assessment. No usable gap yields an empty session list, partial coverage and a warning, never an invented slot.

RF-CS-06. Supply a fresh complete schedule with revised dates and mastery. Missed IDs must belong to the parent plan. Reallocate outstanding work including missed sessions. Plans are immutable, each correction creates a new ID. The student controls these private snapshots. G3 never edits the academic record.

SyncAcademia 0.1.3 owns academic schedules, evaluations and resources. ChronoStudy owns availability, effort and planning. For linked schedules ChronoStudy calls G1 over authorized HTTP using syncacademia_consultar_agenda with periodId, from and to covering all windows, then syncacademia_consultar_evaluacion for relevant IDs under syncacademia:read. Merge G1 occurrences with personal busy intervals. Verify submitted deadlines against G1 and reject conflicts with 409. Ask for missing personal constraints. Use only complete authorized snapshots aged at most 15 minutes at submission. Refresh stale data (409). On denial stop the linked flow, on outage offer a separately entered manual schedule. No direct G1 call on read or export. Use test doubles until G1, G3 and platform approve membership checks, shared IDs and planning fields.

## 3. Operations

| Tool | Relative route | Input → output | Permission · confirmation · timeout | Use and clarification |
|---|---|---|---|---|
| `chronostudy_create` | `POST /planes` | Schedule → 201 Plan | chronostudy:create · explicit · 10s | Create a private study proposal. Ask for study windows, commitments, deadlines, grade weights, difficulty and mastery. |
| `chronostudy_read` | `GET /planes/{planId}` | planId → 200 Plan | chronostudy:read · not_required · 5s | Retrieve a saved proposal. Select an owned plan. |
| `chronostudy_revise` | `POST /planes/{planId}/reajustes` | Revision → 201 Plan | chronostudy:revise · explicit · 10s | Create an independent revision. Ask what changed and refresh the schedule. |
| `chronostudy_export` | `GET /planes/{planId}/calendario` | planId → 200 Calendar | chronostudy:read · not_required · 5s | Download an iCalendar snapshot. Explain that imports do not sync. |

## 4. Files and retention

RF-CS-07 and RNF-CS-02. No file input. Write Calendar.content verbatim as UTF-8 .ics for the owner to import offline. Return an empty calendar if no sessions exist. No remote calendar writes. Purge plan and input after 30 days or upon revocation. Generate downloads on demand without storage. Local copies remain with the student.

## 5. Execution

All calls are direct. No job polling.

## 6. Messages

The linked mode proposes receiving G1 load, assessment and calendar changes after persistence. See event_01, event_02 and event_04 in AsyncAPI for exact v1 addresses, schemas and examples. Only authorized G3 subscriptions may mark the corresponding snapshot stale. Require a verified resource mapping even when ownerId is null. Never infer identity or automatically revise a plan. Deduplicate eventId for seven days and ignore older resourceVersion values per type and resource. On gaps, missed delivery or restart, fetch a fresh authorized agenda from G1 before recalculation. G1 proposes retries for 24 hours. Transport, mapping and subscription approval remain open. Manual mode works independently.

## 7. Agent and acceptance

All four tools are proposed for chat. Explain missing capacity and the age of saved plans. For a fully occupied window expect no sessions and positive unscheduled minutes. For a changed deadline expect a new plan ID and unchanged parent. Replay event_02 twice and expect one invalidation. RNF-CS-01 requires separate mobile and desktop browser checks. Test offline import by opening the example calendar without network access.


### Shared operation rules

All rows are proposed for the central platform acting for one student. Tool alias equals operationId. Use the row's purpose as the trigger. Read the exact JSON schemas, required fields, parameter examples and success/error examples at the corresponding OpenAPI path. Arrays are bounded snapshots without pagination. Empty arrays mean a completed search with no items. For partial coverage surface meta.warnings and meta.missingFields before presenting results.

Verify caller, issuer, audience, expiry, delegation, scope and resource ownership on every request. Never accept a student identifier from chat as proof. GET reads private data without mutation. POST creates private state and requires platform verification of X-Confirmation-Id bound to student, operation, exact input and versions. Reject altered or expired approval. No public sharing. Limit 30 calls per student per service per minute.

For 24 hours retain a POST key, request digest and result reference scoped to student and operation. Replay with identical input and approval identity returns the original resource after access checks, even during processing. Different input under the same key returns 409. Revocation overrides replay. Retry GET and identical POST on timeout, 429 or 503 after 2, 4 and 8 seconds. Otherwise stop. Correct 400 syntax, renew 401 identity, stop on 403, refresh missing or expired 404 references, resolve 409 conflicts and ask for corrected 422 data. Errors use application/problem+json. No file content or credentials in diagnostics.

## 8. Evidence and review

For local contract checks validate each request and response example against its adjacent schema with local references resolved. For integration, submit the documented example with a test delegation and valid approval where required. Compare status and data fields, replay the POST twice and expect one resource. Change the body under the same key and expect 409. Try another student's resource and expect denial. Simulate provider outage and expect 503 for a required dependency before acceptance. Domain cases appear above.

Proposed numbers are review targets. No live test or approval recorded. Platform identity, confirmation, retention and environment decisions affect every route. Group 3, consumers and integration lead must review before deployment. Add optional fields within v1 only where readers tolerate them. Coordinate incompatible changes under a new route version.
