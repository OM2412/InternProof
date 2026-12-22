# InternProof API

For the company directory, manual source review, and response/correction workflow, see [Company research](company-research.md). For production hosting, migrations, environment variables, and health checks, see the [deployment checklist](../../docs/deployment.md).

A private, opt-in sync API for Node.js 24 and PostgreSQL 16+. The website and Chromium extension still run locally without this API, an account, or a network connection. No hosted service is required or provisioned.

## Run locally

1. Start PostgreSQL 16+ locally (native install or a local container). Create a dedicated, non-superuser PostgreSQL role and an empty database owned by that role. Use `psql` as a database administrator, choose a password when prompted, and keep it out of Git:

   ```sql
   CREATE ROLE internproof LOGIN;
   \password internproof
   CREATE DATABASE internproof OWNER internproof;
   ```

2. Copy `apps/api/.env.example` to `apps/api/.env`. Fill in `DATABASE_URL` for that local database. Keep the default loopback binding. Set `CORS_ORIGINS` to the exact clients you want to allow, such as `http://localhost:5173` for Vite, and add the installed extension's `chrome-extension://<extension-id>` origin if needed. Multiple origins are comma-separated. Do not use `*`.
3. From the repository root:

   ```powershell
   npm --prefix apps/api ci
   npm --prefix apps/api run migrate
   npm --prefix apps/api run dev
   ```

4. Check `http://localhost:8787/health` and `http://localhost:8787/ready`. Readiness requires the current database migration, not an identity-provider login. For compiled output, run `npm --prefix apps/api run build` and then `npm --prefix apps/api start`.
5. To seed synthetic company and campaign data, set `ALLOW_SYNTHETIC_SEED=1` in the local environment and run `npm --prefix apps/api run seed`. Seeding refuses non-loopback or production configurations and never creates accounts or tokens.

## Identity configuration still required

Configure an OIDC provider to issue short-lived, signed JWT **access tokens** for a dedicated InternProof API audience. Set `OIDC_ISSUER` to the exact issuer, `OIDC_AUDIENCE` to that API audience (not a frontend client ID), and `OIDC_JWKS_URL` to the provider's trusted JWKS URL. The API uses `jose` with RS256 or ES256, requires `sub`, `exp`, and `iat`, checks `nbf` when present, and limits token age to one hour. Configure the `internproof:sync` scope (or `OIDC_SYNC_SCOPE`) and `at+jwt` token type (or explicitly set `OIDC_ACCESS_TOKEN_TYPE` for the provider's access-token profile). Keep ID tokens out of this flow; enforce a distinct API audience and a scope issued only in access tokens.

Phase 05 is a resource server, not a sign-in or token-issuing service. Obtain a token using your provider's supported public-client flow or local tooling. In `/workspace/sync` or the extension popup's **Optional private sync**, provide the short-lived access token for the current page/popup session. It is sent only as the API `Authorization` header and is not saved. There is no redirect sign-in, refresh-token flow, frontend client secret, IdP provisioning, or production fixture authentication. Leaving all OIDC settings unset disables the private API; guest tools continue to work.

The web client defaults to `http://localhost:8787`; set the optional public `VITE_SYNC_API_ORIGIN` in `apps/web/.env` to override it. The extension deliberately only connects to `http://localhost:8787` in this phase, via an exact CORS allowlist and a loopback CSP rule. Verify the unpacked extension in Chromium before relying on its sync integration.

## Architecture and data

- `apps/contracts/v1` owns versioned DTOs, exact allowlist validation, a typed HTTP client, and the opt-in retry coordinator. The browser bundles do not include server code.
- `src/domain` defines repository and identity ports. `src/application` derives ownership from verified identity, validates writes, and returns structured errors. `src/infrastructure` provides PostgreSQL and OIDC adapters; `src/http` provides Fastify routes, exact-origin CORS, a 12 KiB JSON body limit, a bounded per-IP rate limit, and structured logs with route templates rather than bodies, credentials, or evidence.
- `001_workspace.sql` defines users, company identities, recruitment campaigns, owned opportunities, applications and stage history, scan results and UTF-16 evidence spans, synchronization metadata, and audit events. Owner-qualified primary/foreign keys prevent cross-account links; application deadlines, active copies, and audit reads are indexed. Audit events contain identifiers/actions, not record content. `002_moderation_foundation.sql` reserves private report and moderation tables; `003_community_reporting.sql` adds the consented workflow, private audit history, public catalog and outbox. See [Community reporting](community-reporting.md).
- Sync writes serialize per account in a PostgreSQL transaction. An account-scoped stable record UUID identifies each copy; an operation UUID and payload fingerprint make lost-response retries safe. An expected version rejects conflicting edits. Deleting a copy removes its detail rows and leaves only version/idempotency metadata and audit identifiers. Local deletion is independent of server deletion.

| Endpoint | Contract |
| --- | --- |
| `GET /health`, `GET /ready` | Liveness and migration readiness; no account required |
| `GET /v1/me` | Private account ID derived from issuer and subject |
| `GET /v1/applications`, `GET /v1/scans` | Owner's active copies, 50 per page; use `?after=<next>` until `next` is null |
| `GET /v1/{applications,scans}/:id` | One active owned copy or `404` |
| `PUT /v1/{applications,scans}/:id` | `{ mutationId, expectedVersion, data }`; version `0` creates, a matching version updates, `data: null` deletes. Conflicts return `409` with current receipt metadata when available. |

Errors use `{ error: { code, message, requestId, current? } }`. Unauthenticated requests receive `401`; missing permission or an unapproved browser origin receives `403`. Phase 06 adds private report submission and a public aggregate stream only. There are no company verdicts, automatic applications, or government submissions.

## Client privacy and limitations

The website can sync reviewed application fields and saved findings; the extension can sync only saved findings. Private notes, source URLs, original scans or DOM text, cookies, password/OTP fields, and browsing history are not part of the contracts. A preflight scrub rejects common credential patterns; no free-text scrub can guarantee it detects every unlabeled secret. Approve each exact payload only after reviewing it. Retry the same copy after an outage or sign in with a fresh token. On conflict, review the latest server copy and explicitly accept its version before uploading again. There is no background sync, automatic merge, or import into another device's guest workspace. Account copies can be inspected via the web UI or fetched and deleted through the authenticated API.

## Verify

```powershell
npm --prefix apps/api run typecheck
npm --prefix apps/api test
npm --prefix apps/api run build
# Set TEST_DATABASE_URL to a disposable PostgreSQL 16+ database before running this command.
npm --prefix apps/api run test:postgres
```

The HTTP suite uses ephemeral signing keys and an in-memory repository. `test:postgres` creates and drops its own uniquely named schema and otherwise skips if `TEST_DATABASE_URL` is unset. Run it with a dedicated disposable database user that can create schemas. No production process imports the test signer or repository.
