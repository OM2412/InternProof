# InternProof deployment checklist

This repository contains deployable product packages, but it does not provision hosting, PostgreSQL, an OIDC tenant, a browser-extension store listing, or a production NightWatch service. Treat this checklist as the boundary between local verification and infrastructure that an operator must configure and approve.

## Release prerequisites

- Node.js 24.x and npm are available in the build environment.
- The release checkout contains every intended root and `apps/` file in the release commit. Do not release from an untracked or partially copied workspace.
- PostgreSQL 16+ is provisioned with a dedicated non-superuser role and database. Keep `DATABASE_URL` in a secret manager or protected environment, never in Git or logs.
- An OIDC provider can issue short-lived, signed **access tokens** for a dedicated InternProof API audience and the required scopes.
- A trusted HTTPS origin is available for the web app. The API and web origins are known exactly so CORS can remain an allowlist.
- If NightWatch is used, GitHub CLI/Omega/Tirion access is configured separately on the trusted operator host. NightWatch is manual and human-reviewed; it is not a deployment controller.

## Build and verify

Run the root checks first:

```powershell
npm ci
npm run typecheck
npm test
npm run test:coverage
npm run build
git diff --check
```

Then verify each product package from the repository root:

```powershell
npm --prefix apps/api ci
npm --prefix apps/api run typecheck
npm --prefix apps/api test
npm --prefix apps/api run build

npm --prefix apps/web ci
npm --prefix apps/web run typecheck
npm --prefix apps/web test
npm --prefix apps/web run build
npm --prefix apps/web run test:production

npm --prefix apps/extension run typecheck
npm --prefix apps/extension test
npm --prefix apps/extension run build
npm --prefix apps/extension run verify
```

There is no repository lint script at present. Typechecking, the package test suites, production artifact checks, builds, and `git diff --check` are the currently defined automated release checks. Perform the manual browser smoke tests in the web and extension READMEs before a real release.

## API configuration and database

Copy `apps/api/.env.example` to a protected runtime environment. Configure:

- `DATABASE_URL`: PostgreSQL connection URL for the dedicated application role.
- `HOST` and `PORT`: keep the default loopback binding for local use. If the API must listen on a private interface, put it behind a trusted TLS reverse proxy or private network and set proxy-level controls deliberately.
- `CORS_ORIGINS`: comma-separated exact origins only, such as the deployed web origin and an explicitly approved extension origin. Never use `*`.
- `OIDC_ISSUER`, `OIDC_AUDIENCE`, and `OIDC_JWKS_URL`: set all three or leave all three unset. The configured issuer and JWKS URL must use HTTPS outside loopback development.
- `OIDC_SYNC_SCOPE`, `OIDC_ACCESS_TOKEN_TYPE`, and `OIDC_MODERATOR_SCOPE`: use the defaults unless the provider's access-token profile requires an explicit change.
- `ENABLE_COMMUNITY_REPORTS=1`: enable only after OIDC is configured and migrations are current.
- `ALLOW_SYNTHETIC_SEED=1`: local synthetic data only; do not enable in production.

Apply migrations before starting the API:

```powershell
npm --prefix apps/api run migrate
npm --prefix apps/api start
```

Migrations `001_workspace.sql` through `004_company_research.sql` run in one transaction under a PostgreSQL advisory lock. Applied migrations are checksum-checked; never edit an applied migration. A failed migration must be investigated and rerun after the underlying database issue is fixed.

Check both endpoints through the intended network path:

```text
GET /health  -> liveness only; no database guarantee
GET /ready   -> database connectivity and current migration readiness
```

Do not treat `/health` as proof that private features are available. Keep `/ready` useful to the orchestrator, but restrict any public operational dashboard from exposing database details or environment values.

## Web hosting

Deploy the contents of `apps/web/dist` at the root of a dedicated HTTPS origin. Build with the public API origin explicitly set when private API features are intended:

```powershell
$env:VITE_SYNC_API_ORIGIN = 'https://api.example.invalid'
npm --prefix apps/web run build
```

This is a public build-time URL, not a password or client secret. Verify that the built origin is the intended API before publishing. The API must separately allow that exact origin in `CORS_ORIGINS`.

For Vercel, configure `apps/web` as the project root, use `npm run build`, and publish `dist`. The adjacent `apps/web/vercel.json` sends client-side routes to `/index.html` while excluding the app’s public assets, extension download, manifest, and service worker from the SPA rewrite.

Configure the static host to:

- serve real files before applying SPA fallback to `/index.html`;
- rewrite known client routes such as `/workspace/reviews` to the shell, but never rewrite missing assets or API paths to HTML;
- serve `/sw.js` as JavaScript and allow normal revalidation so service-worker versions can change;
- serve `Cache-Control` values appropriate to immutable hashed assets, the shell, and `sw.js` rather than caching private data;
- enforce HTTPS and redirect HTTP before the app is served;
- send at least `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and an environment-specific restrictive CSP. The CSP should allow only same-origin scripts/assets plus the exact configured API origin in `connect-src`; do not add broad wildcards or third-party script sources without review;
- consider `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, a restrictive `Permissions-Policy`, and HSTS after HTTPS is confirmed for the entire origin.

The service worker intentionally bypasses API requests, authorization-bearing requests, downloads, and private/no-store responses. Do not add a host-level cache rule that defeats those boundaries.

## Extension distribution

The extension is a Manifest V3 Chromium developer preview, not a signed store release. `apps/extension/dist/unpacked/` and the ZIP produced by its build are local artifacts. Review the unpacked manifest and run `npm --prefix apps/extension run verify` before distributing a ZIP.

The extension's optional sync and reporting clients deliberately connect only to `http://localhost:8787`, and its CSP allows only that loopback API. A hosted API or store distribution therefore requires a separately reviewed product change; do not attempt to enable it by changing a deployment environment variable. The workspace-origin setting only controls where the extension opens the website and must remain an exact HTTPS origin outside local development.

## External services and operational boundaries

- **PostgreSQL:** required for private sync, community reporting, and research. Backups, restore drills, encryption, rotation, monitoring, and capacity are infrastructure responsibilities not provided here.
- **OIDC provider:** required for private endpoints. Configure audience, issuer, JWKS, access-token type, sync scope, and moderator scope; do not use ID tokens or long-lived browser refresh tokens in this flow.
- **Web hosting/reverse proxy:** required for the static frontend, HTTPS, SPA fallback, security headers, and edge rate limiting.
- **GitHub and SonarQube Cloud:** used by live NightWatch monitoring and quality evidence. SonarQube MCP is not part of this repository; live quality status must come from the configured CI/Scout integrations, not an assumed local connection.
- **NightWatch operator tools:** live repair requires the explicitly documented Omega/Gemini/Tirion setup and human review. It has no durable hosted scheduler and never deploys or merges a candidate automatically.

## Known limitations before production use

- No hosting, managed database, reverse-proxy configuration, secret manager, backups, or disaster-recovery automation is included.
- The API is a bearer-token resource server, not an identity provider or sign-in system. There is no refresh-token flow, account provisioning, or cookie session.
- API rate limiting is bounded in-process. A multi-instance deployment needs trusted edge/distributed rate limiting and capacity testing.
- Complaint drafts and workspace data are browser-profile local; exports are plain text and are not remotely erased. Pattern redaction is not DLP or independent verification.
- The extension has no store listing and its optional API integration remains local-loopback only.
- Real-browser accessibility, installation, offline, network-loss, and device testing remain manual checks in the package READMEs.

## Go-live sign-off

Before approving a release, an operator should record:

1. All root and package checks above passed from the exact release commit.
2. `git diff --check` is clean and no intended package files are untracked or omitted.
3. Production values were injected without printing secrets; `DATABASE_URL` and OIDC values were not committed.
4. Migrations completed, `/health` and `/ready` were checked through the deployed path, and API logs contain no request bodies, authorization headers, tokens, or report text.
5. CORS, CSP, reverse-proxy timeouts, request-size limits, edge rate limiting, HTTPS, backups, and restore procedures were reviewed.
6. Manual web and extension smoke tests passed on supported Chromium/browser targets, including keyboard navigation and reduced-motion behavior.
7. The team accepted the limitations above and explicitly approved any external service, paid model call, publication, or deployment operation.
