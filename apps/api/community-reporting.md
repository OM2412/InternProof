# Phase 06 · Community reporting

## Enable locally

1. Use the [Phase 05 setup](README.md#run-locally) with Node 24 and a local PostgreSQL 16+ database. Run `npm --prefix apps/api run migrate` to apply `003_community_reporting.sql`. Existing Phase 05 foundation rows stay private and are not treated as consented submissions.
2. Configure the OIDC issuer, API audience, and JWKS URL. A short-lived token with the API's existing sync scope can report. To moderate, the same token must also carry `OIDC_MODERATOR_SCOPE` (default `internproof:moderate`). Grant that scope only to designated moderator accounts. A moderator cannot review their own report. There is no guest or fixture authentication in production.
3. Add exact website and unpacked-extension origins to `CORS_ORIGINS`. Set `ENABLE_COMMUNITY_REPORTS=1` and start the API. The flag defaults off; intake and public API routes remain unavailable without configured OIDC and migration 003. The extension targets only `http://localhost:8787`.
4. For local examples set `ALLOW_SYNTHETIC_SEED=1` and run `npm --prefix apps/api run seed`. The fixture catalog has an invented company and a neutral, explicitly synthetic campaign alias; no fake submissions, reporters, or live counts are seeded. For real use, a database operator creates vetted `recruitment_campaigns` and `public_campaign_catalog` entries. Never use reporter-supplied names, private URLs, evidence or identifying details as public labels; do not attribute campaigns to an employer based on a listing's claim.

## v1 contracts

| Method and route | Access and payload |
| --- | --- |
| `GET /v1/reports/status` | Public `{ enabled }`; indicates service configuration and migration readiness, not a token check |
| `POST /v1/reports` | Authenticated `{ operationId, consent: true, report: { target, label, opportunityUrl, category, description, evidence, publicCampaignId } }`; returns private report (201). URL, excerpt, and catalog reference may be null. |
| `GET /v1/reports[?after=…]`, `GET /v1/reports/:id` | Owner-only paged history or report with status/audit history |
| `POST /v1/reports/:id/challenges` | Owner-only `{ kind: 'correction' or 'appeal', description }`; one open request per report |
| `GET /v1/moderation[?state=…&after=…]`, `GET /v1/moderation/:id` | Moderator-only queue and private evidence/audit detail. `state=challenged` shows open correction/appeal requests. |
| `PUT /v1/moderation/:id` | Moderator-only `{ version, state, note, evidenceReviewed, publishCampaignId }`; latest report version required |
| `GET /v1/intelligence/campaigns` | Vetted catalog aliases and attribution labels, not company identities |
| `GET /v1/intelligence[?from=YYYY-MM-DD&to=YYYY-MM-DD]` | Public snapshot of eligible reports, distinct reporter counts, evidence-reviewed counts, daily UTC trends, category and campaign totals. Defaults to 90 days; maximum 366. |
| `GET /v1/intelligence/events` | Public SSE carrying only `{ revision }` with an `id`. Supports `Last-Event-ID` and `aggregate` or `reset` events. Fetch the snapshot to read current counts. |

Reports start `pending`, move to `under_review`, and can be `reviewed`, `rejected`, or `corrected`. Final states may be reopened. A correction changes the disposition and public inclusion, not the source allegation or evidentiary record; the moderator records the rationale. Owners can request a correction or appeal from private history. An authenticated person can request a correction for a catalogued campaign from its public detail link (`campaign_correction`); this does not assert company representation, and the request itself can never be published in the counts. A moderator must act on the affected report separately.

## Data and realtime

- `003` adds report versioning, consent timestamps, strict fields, an account-scoped operation ID and duplicate key, audit events with actor and review/publication decisions, a one-open-challenge constraint, a curated public catalog, a singleton revision cursor and a transactional outbox. Submissions serialize per account; same-operation retries return the original report and same-listing/category duplicates conflict for that account. Separate accounts still count separately. The rolling account limit is ten new reports per day, in addition to API IP limits.
- Moderation locks the report and compares versions. Publication (or withdrawal on reopen) and its outbox revision commit together. One cursor row assigns commit-ordered revisions across API instances. SSE polls the durable outbox; a stream replays up to 100 missed revisions from a retained tail of 500, or issues `reset`. Clients deduplicate revisions and refresh the snapshot after reconnect. The snapshot reads the revision and counts in a single SQL statement. Stream connections are bounded and use heartbeats; configure any reverse proxy to avoid buffering event streams.
- Only a reviewed/corrected report explicitly assigned by a moderator to a catalog alias is counted. No report IDs, free-form text, URL, evidence excerpt, credentials or reporter IDs enter public snapshots or events. Evidence-reviewed counts mean examination, not corroboration or an official finding. Review local text manually: validation rejects common credentials and unsafe URL components but cannot recognize arbitrary unlabeled secrets. There is no automatic company verdict, official finding, or government submission.

## Verify

`npm --prefix apps/api test` uses test-only OIDC signatures and a repository fixture. It exercises two independent loopback SSE connections and reconnection. Set `TEST_DATABASE_URL` to a disposable PostgreSQL database and run `npm --prefix apps/api run test:postgres` for real migrations, transactions, outbox and SSE tests. The tests create isolated schemas. A live external provider is not required by automated tests.

For a manual browser pass, use two browser sessions on `/intelligence`. Confirm an initially empty state, then submit a synthetic report as a regular user and ensure no public count changes. With a different moderator account, review the evidence and explicitly assign the synthetic campaign. Confirm both sessions refresh with the same counts; disconnect one, reopen the report to withdraw publication, then reconnect and confirm the corrected snapshot. Check keyboard access to report confirmation, private history, campaign navigation, filters, and the Chromium popup. Do not use real recruiting or reporter data in this pass.
