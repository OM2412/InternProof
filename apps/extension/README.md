# InternProof Chromium extension

A desktop Chrome and Edge Manifest V3 developer preview, targeting Chromium 109 or newer. It classifies payment wording with the same analyzer as the student workspace. It does not score fraud risk, verify employers, automatically submit reports, or auto-fill applications. Firefox, Safari, and mobile are unavailable; other Chromium browsers are untested. No store listing or installer is provided.

## Build and verify

Use Node.js 24. The extension reuses the website’s installed TypeScript and Vite and adds no dependencies. From the repository root:

```powershell
npm --prefix apps/web ci
npm --prefix apps/extension run typecheck
npm --prefix apps/extension test
npm --prefix apps/extension run build
npm --prefix apps/extension run verify
```

- Unpacked extension: `apps/extension/dist/unpacked/`
- Download: `apps/extension/dist/internproof-chromium-preview.zip`
- Toolbar icons are generated from the existing project shield mark with Node.js built-ins and included in both package outputs.
- Website build: `npm --prefix apps/web run build` creates the same ZIP at `apps/web/dist/downloads/internproof-chromium-preview.zip`. Verify both with `npm --prefix apps/extension run verify -- --website`.

## Install on Windows, macOS or Linux

1. Use `dist/unpacked/` directly, or download the ZIP from the website’s **Extension download** section. Extract it with **Extract All** on Windows, Finder on macOS, or an archive manager/`unzip` on Linux.
2. Enter `chrome://extensions` in Chrome or `edge://extensions` in Edge. Enable **Developer mode** and choose **Load unpacked**.
3. Select the directory that contains `manifest.json` (not the ZIP), then pin InternProof from the Extensions menu. Managed browser policies may disable unpacked installs.
4. The overlay handoff opens the live student workspace by default. To use a development server, open **Saved → Workspace address** in the popup and enter its HTTPS origin or loopback HTTP origin, such as `http://localhost:5173`. The panel opens `/workspace/reviews` on that origin without attaching any data.

## Privacy and scope

- **`activeTab`** is used after a toolbar gesture to identify the current eligible page. **`scripting`** injects into that page’s top-level document only after the selected-text command or the separate page-wide approval. Nothing runs on new tabs automatically.
- The extractor skips forms, inputs, editable areas, hidden or zero-layout text, embedded frames, and explicitly private sections. Known passwords, OTPs, and token patterns are removed before data crosses the extension’s internal message boundary; unlabelled secrets and unusual page layouts are not reliably detectable. Review the exact redacted text before manually sharing it.
- **`storage`** is restricted to trusted extension contexts. A deliberate save retains only the classification, explanation, evidence excerpt, and time; up to 30 local findings are kept. Resume text is saved separately only when you choose **Save resume locally** and remains in this browser’s `chrome.storage.local`; it is never sent to the API. The popup can delete findings and the overlay can delete the saved resume. No cookies, browsing history, source URLs, or full scanned page text are stored. No scan is sent automatically.
- The result overlay prefers visible job-description/main containers and excludes navigation chrome in page mode. The **Resume Match** tab compares resume text locally; selectable text can be read from `.txt`, `.md`, or text-based `.pdf` files. Scanned PDFs require manual paste.
- Extraction is limited to rendered top-level HTML (up to 24,000 UTF-16 code units or 18,000 visited nodes). Browser-internal pages, stores, PDFs, local files, embedded frames, and shadow-root content are not scanned. Exact evidence offsets refer to the redacted extracted text, not HTML source. Extraction yields in batches; canceling suppresses late results, but cannot interrupt the analyzer’s brief synchronous call once it has started.
- Copy/paste is manual consent: review the text or report draft, copy only what you choose, then paste on the website or into your own draft. Opening the workspace URL sends no scan data. There is no automatic clipboard access or submission. Unauthenticated handoff remains available independently of optional sync.

## Optional private sync

Configure the [local API and identity provider](../api/README.md) and allow the exact `chrome-extension://<extension-id>` origin. In **Optional private sync**, supply a short-lived API access token, select a saved finding, and explicitly approve the shown excerpt and classification. The token is held only while the popup is open. The extension connects only to `http://localhost:8787`; no host permissions were added. Existing findings receive stable IDs on first read. Retry the same reviewed payload after a lost connection, or review the server version before replacing a conflicting copy. Clearing local findings does not remove server copies.

## Private community reporting

Expand **Private community reporting** in the popup after configuring the [local API](../api/community-reporting.md). Use a short-lived access token, fill the form manually, review the exact fields, consent, and confirm submission. The popup can load private report statuses. For evidence details, corrections, and appeals, open the student website. The overlay’s reporting link opens the website form without passing page data. The popup only contacts `http://localhost:8787`; no permissions were added.

For the complete web/API/extension release checklist and the current production limitations, see the [deployment checklist](../../docs/deployment.md).

## Manual browser smoke test (not yet run)

- Load the unpacked extension in desktop Chrome and Edge. Check that the manifest loads and the toolbar popup opens without extension errors. Confirm the website ZIP extracts to the same file layout.
- Select a multiline excerpt on a normal HTTP(S) page, for example a heading containing `🌙 भर्ती` followed by `इंटर्नशिप के लिए ₹५०० रजिस्ट्रेशन फीस देनी होगी।`. Scan the selection, verify the highlighted phrase and explanation, and check that nothing outside the selection appears.
- On an approved test page, try page mode with hidden text, an editable input, and a labelled dummy OTP. Confirm exclusions, then try neutral wording, a restricted tab, and cancellation on a long page. Dismiss with Escape while focused in the panel or with **Dismiss panel**; verify the host UI is unaffected.
- Save a finding, reopen the popup, verify the record, then delete it. Review a report draft without submitting it. Open the workspace from **Manual workspace handoff** and confirm it starts empty until you paste the chosen text.
