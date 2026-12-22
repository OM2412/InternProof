# Phase 07 · Company and campaign research

## Enable and use

Run `npm --prefix apps/api run migrate` against PostgreSQL 16+ to apply `004_company_research.sql`. Existing Phase 06 routes and the `003` readiness check are unchanged. The public research directory needs migration 004 but no sign-in. Writes use the Phase 06 community flag, OIDC configuration, and published-origin allowlist. A designated reviewer needs the existing API scope and the additional moderator scope. No new browser permissions or external credentials are needed.

- Open `/intelligence/profiles` to find companies by name, domain or alias and campaigns by alias or referenced company. Company identity is separate from campaign attribution. Compare two or three campaigns using the same current public date window; open an individual profile for source cards, the evidence timeline, an accessible table, and report-category counts. No data is displayed as a reputation or fraud score.
- In `/workspace/reports`, open **Research desk** with the moderator scope. Create a company profile or load an existing profile ID. A new campaign requires a company profile ID to indicate the identity it references, not the operator. Existing Phase 06 catalog entries remain available even without Phase 07 annotations. Review using primary sources, neutral public labels and a private reasoning note. Pick **Inaccessible** if a source cannot be read; it never supplies a fact or a visitable link in the public profile. Do not bypass access restrictions.
- On a profile, use **Respond or request a correction**. The requester reviews the payload and consents before submission. Requests are visible to the requester and moderators only; they do not establish authority to speak for a company. A moderator records a disposition in **Review responses** and applies any supported revision separately through the research desk or the existing report moderation queue. Accepting a response does not publish it or endorse its claims.
- The loopback-only seed is synthetic: it supplies an invented company and campaign with no reviewed evidence, claims, accounts, or reports. Tests that need sources use invented `.invalid` domains. No external registry was queried or verified.

## API contracts

All routes below are under `/v1/research`; the [shared contracts](../contracts/v1/research.ts) define exact fields and states. Writes validate the contract on both client and server. Reads use the existing structured errors, restrictive CORS, and caches are disabled.

| Method and path | Access and behavior |
| --- | --- |
| `GET /?q=…` | Public directory; literal case-insensitive search, up to 50 per type, with `limited` if truncated. |
| `GET /profiles/{company,campaign}/:id` | Public identity or campaign profile, published observation metadata and supported contradictions. |
| `GET /feedback?after=…`, `POST /feedback` | Owner-only history (paged) and consented, idempotent response or correction intake. |
| `GET /moderation/feedback?after=…`, `PUT /moderation/feedback/:id` | Moderator-only queue and version-checked decision. Self-review is blocked. |
| `PUT /moderation/companies/:id`, `PUT /moderation/campaigns/:id` | Moderator-only profile save. A version of `0` creates an initial research record; matching current versions are required for updates. |
| `GET /moderation/sources/{company,campaign}/:id`, `PUT /moderation/sources/:id` | Moderator-only source metadata and versioned source review. |
| `GET /moderation/history/{company,campaign,source,feedback}/:id` | Moderator-only audit ledger, including former values and actor attribution. |

## Storage, provenance and publication

Migration 004 adds `company_profiles`, `campaign_research`, `research_sources`, `research_feedback`, and `research_versions`. Company canonical names and domains are unique after validation; aliases can legitimately overlap and never merge identities. Profile edits use optimistic versions, and previous public and private review values are retained for audit. Submission retries reuse an account-scoped operation ID. Research feedback allows five new requests per account per rolling day, in addition to API limits.

The pluggable `SourceProvider` records provenance and review timing. Only the manual provider is installed; the server makes no requests to source URLs, follows no redirects, and ingests no HTML. External links must be plain HTTPS with no credentials, query, or fragment; they are opened only at the reader's choice in a new tab. Manually reviewed registries and career pages can support structured identity claims; public advisories can record an observed recruiter domain. A mismatch is shown only when reviewed sources establish both sides and official sources agree. A community report is still an allegation, even when examined. In a public community observation, the timestamp is reduced to the UTC day and the reporter, source URL, evidence, notes and report identifier are withheld.

Community observations are public only while the linked report remains eligible for that same campaign. Reopening, rejecting, or publishing a corrected decision without the campaign removes the contribution and its linked public source; correcting and explicitly republishing keeps it eligible. Phase 06 aggregation and transactional-outbox rules still apply. Public research revisions use the same outbox to invalidate connected snapshots. No government submissions or automated identity verification are provided.

## Verify

Run `npm --prefix apps/api test` for contract, projection, authorization, and workflow regressions. Set `TEST_DATABASE_URL` to a disposable PostgreSQL 16+ database and run `npm --prefix apps/api run test:postgres` for real uniqueness, migrations, audit retention, report correction, and aggregate integration. The checks use isolated schemas. Without a database, the latter tests explicitly skip. Manual browser and live OIDC checks are separate: use synthetic profiles, role-scoped tokens, and confirm that unauthorized editors receive an error, report withdrawals remove public observations, and evidence and comparison tables are usable by keyboard.
