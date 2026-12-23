# InternProof Web

A React, TypeScript, and Vite frontend with a public editorial landing page, a local-first student workspace, and an opt-in integration with the sibling API. Guest tools require no account, backend, or API keys. Use Node.js 24.x (the same major as the root project) and npm.

## AI-Assisted Engineering

Development was human-directed and AI-assisted: Tirion (GPT-6.2-Sol) handled primary coding, Omega (Gemini 2.5 Flash) orchestrated agent workflows, and the maintainer set the scope and reviewed changes. GitHub Copilot assisted with selected frontend and documentation updates.

## Product Demo

[![Watch the InternProof demo](https://img.youtube.com/vi/KnOECHaa228/hqdefault.jpg)](https://youtu.be/KnOECHaa228)

[Watch the product demonstration on YouTube](https://youtu.be/KnOECHaa228) · [Live website](https://intern-proof-nine.vercel.app/) · [GitHub project](https://github.com/OM2412/InternProof)

## Run locally

From the repository root:

```powershell
cd apps/web
npm ci
npm run dev
```

Open the URL printed by Vite (usually `http://localhost:5173`).

| Path | What’s available |
| --- | --- |
| `/` | Public landing page with onboarding, labelled fictional previews, methodology and product links. |
| `/extension` | Real Chromium developer preview download, installation steps and manual handoff instructions. `/#download` remains available. |
| `/nightwatch` | Read-only playback of a historical repair shift. No live telemetry, runtime logs, or operational controls. |
| `/design-system` | Colors, typography, keyboard-operable tabs, form validation, dialog, and local feedback examples. |
| `/workspace` | Student dashboard: recent scans, saved opportunities, upcoming deadlines, and application stage counts. |
| `/workspace/reviews` | Paste recruitment text and run the canonical analyzer in your browser. |
| `/workspace/history` | Reopen exact evidence and save or unsave an opportunity. |
| `/workspace/applications` | Add, edit, archive, restore, and delete applications; switch between List and Kanban. |
| `/workspace/data` | Export personal data as JSON or delete all local workspace records. |
| `/workspace/complaints` | Prepare and review a private complaint draft and manually hand off to an official authority. |
| `/workspace/privacy` | Manage private complaint storage consent, export and deletion. |
| `/workspace/sync` | Opt in to sending reviewed copies of applications or saved scans to a configured private account. |
| `/workspace/reports` | Submit private reports with consent, view history, request corrections or appeals, or open the scope-protected moderator queue. |
| `/intelligence` | Search and filter eligible campaign aggregates with live connection status, campaign detail links and accessible trend/category displays. |
| `/intelligence/profiles` | Search companies and named recruitment campaigns, compare public aggregates, and review source provenance, evidence timelines, and tables. |

## Local data and analysis

The scanner imports the canonical, I/O-free TypeScript analyzer directly. It preserves the UTF-16 indexes of the supplied text, including line endings the browser exposes on paste. Results describe what the text says about payment; they do not estimate fraud risk or verify a company. No API or network request is made to analyze or store a scan. In a secure production context, wait for “Offline ready” before relying on an offline reload.

Versioned IndexedDB storage is scoped to the browser profile and origin. Completed scans store the pasted text automatically if storage is available; saving an opportunity also pins it to the dashboard. Application records include notes and stage history. A company and position, compared after normalizing case, whitespace, and Unicode compatibility forms, are treated as one application even when the source URL differs or an entry is archived. Stage changes are reversible, and each actual stage change is retained in history. The dashboard excludes archived records from progress and excludes archived, rejected, withdrawn, and past-due records from upcoming deadlines.

Do not store sensitive content on a shared profile. Browser settings or clearing site data can remove local records. JSON exports are plain text; deleting local records does not delete downloaded exports. Local records are not uploaded automatically. Optional Phase 05 sync shares only individually approved copies; it does not import server copies or upload private notes, source URLs, or full scan text. See the [API setup](../api/README.md) for PostgreSQL, OIDC, and the exact browser origins to allow.

## Community reporting

Reporting, research and sync share the optional `VITE_SYNC_API_ORIGIN` build variable. Set it explicitly in a production build to enable connections. Only the Vite development server defaults to the local API at `http://localhost:8787`. The backend must be explicitly enabled, migrated, and configured for OIDC. Until then report intake is unavailable; guest tools still work. The landing page uses live or last-available aggregates when it has a backend snapshot and otherwise shows clearly labelled fictional demos. Community reports are allegations, and moderation does not establish who operated a recruitment campaign or amount to an official finding. See [configuration and smoke checks](../api/community-reporting.md).

## Complaint assistance and privacy

Open `/workspace/complaints` to prepare an English or Hindi complaint draft with a dated timeline and optional reviewed evidence. The workflow does not submit complaints, contact government services, or write to public reporting. Open your own Community reports history to consent to copying a selected excerpt, or choose a local scanner excerpt in the wizard. The `.txt` draft and `.json` evidence package are private downloads, not official receipts. An acknowledgement can be recorded only as a user-entered reference.

`/workspace/privacy` explains consent, retention, local export, and deletion. Saving and on-device text attachments require an opted-in secure-context browser store. Without it, draft preparation and export are temporary; remote attachments are never enabled. See the [threat model and security checklist](complaint-security.md).

## Company and campaign research

The directory uses the configured API and migration 004. Public profile claims are limited to manually recorded sources and eligible report metadata; an allegation is not an identity claim. Submit a private response or correction through a profile; moderators work through the research desk in `/workspace/reports`. See the [research guide](../api/company-research.md).

## Extension preview

`npm run dev` and `npm run build` package the sibling extension before starting Vite. The download center serves `downloads/internproof-chromium-preview.zip`; the production copy is in `apps/web/dist/downloads/`. Keep that directory alongside the other static assets when serving the app. The extension and workspace do not share storage or transmit scans between them. See the [extension README](../extension/README.md) for installation, a manual smoke test, and privacy boundaries.

## Mission Control and offline architecture

- Mission Control and the landing-page summary read a hand-curated TypeScript snapshot. It distinguishes the scheduled window and request reservations from activity, and links to the individual and integrated GitHub PRs. No web code reads NightWatch runtime files or connects to its agents, GitHub API or SonarQube.
- The production Vite plugin follows the entry's static imports and emits a content-versioned service worker. It precaches only the HTML shell, static entry dependencies and selected public assets. The worker fills the cache without credentials and rejects redirects, unexpected MIME types and explicitly private/no-store responses. It never writes runtime fetches to Cache Storage. API responses, tokens, evidence files, downloads and private-route chunks are not precached. Local scanner and complaint records remain in their separate existing stores.
- Offline reloads support `/`, `/workspace/reviews` and `/extension` without a query string after the first successful online setup. The download itself, live services, and uncached route modules require connectivity. Site-data clearing, storage eviction and unsupported browsers can remove offline access. The install prompt depends on the browser; where offered, users can also use its install menu. This web app install is separate from the Chromium extension.
- Deploy at the root of a secure HTTPS origin. See the [deployment checklist](../../docs/deployment.md) for required headers, API origin configuration, SPA fallback rules, health checks, and release verification. Serve generated `/sw.js` with a correct JS MIME type and revalidation, serve real static assets before SPA rewrites, and do not rewrite API or missing asset paths to the shell. Do not personalize the static shell at the host. A new service worker waits for existing tabs to close before replacing the cache. The WebP images are derivatives of the existing approved hero and founder assets; the PNG sources are preserved.

## Verify

From `apps/web`:

```powershell
npm run typecheck
npm test
npm run build
npm run test:production
npm run preview
```

`npm run build` outputs to `apps/web/dist`. `npm run preview` serves that build locally. For any later static hosting, serve real assets normally and rewrite unknown page requests to `index.html` so browser-history URLs and the client-side not-found page work on direct visits. No hosting is configured in this phase.

`npm test` covers the analyzer adapter, evidence, application, persistence, route/evidence rendering and offline worker privacy rules. `npm run test:production` serves the built artifacts on loopback and tests the actual manifest, deep links, cache install and simulated offline reload. The repository tests use a test-only IndexedDB implementation; the worker tests simulate cache and connection behavior. Real install, network loss and device behavior also need browser testing.

Manual browser verification is separate. Reload a workspace with records to verify persistence in a real browser, and check 1440px, 768px, 390px, and 320px for overflow on the landing page and workspace. Test the skip links, mobile menus, focus order, tracker dialogs (including Escape and focus after deletion), and Kanban moves with the keyboard. Verify the landing page section jumps, carousels, reporting and scanner previews, extension tabs, FAQ disclosures, and reduced motion. Verify design-system tabs with arrows and Home/End.

The fictional demos never fetch reports, analyze user input, store applications, submit complaints, or install an extension automatically. The extension download is a separate, real developer-preview package. NightWatch numbers on the page are project-reported; the web app does not read its runtime. The hero and founder story use the approved photographs in `public/images`.

The existing analyzer and NightWatch still use the root package. From the repository root, run `npm ci` if root dependencies aren’t installed, followed by `npm run typecheck`, `npm test`, and `npm run build`. The web workspace imports the pure analyzer and does not import the NightWatch runtime.
