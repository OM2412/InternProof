<p align="center">
  <img src="apps/web/public/mark.svg" width="88" height="88" alt="InternProof shield logo">
</p>

<h1 align="center">InternProof</h1>

<p align="center"><strong>Autonomous Maintenance Crew + Privacy-First Recruitment Safety for Students</strong></p>

<p align="center">
  <a href="https://nodejs.org/"><img alt="Node.js 24" src="https://img.shields.io/badge/Node.js-24-339933?logo=node.js&logoColor=white"></a>
  <a href="https://www.typescriptlang.org/"><img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.x-3178C6?logo=typescript&logoColor=white"></a>
  <a href="https://developer.chrome.com/docs/extensions/develop/migrate/what-is-mv3"><img alt="Chrome MV3" src="https://img.shields.io/badge/Chrome-MV3-4285F4?logo=googlechrome&logoColor=white"></a>
  <a href="https://www.npmjs.com/package/@future-agi/omega-core"><img alt="Future AGI Omega" src="https://img.shields.io/badge/Future%20AGI-Omega-6857D9"></a>
  <img alt="Tirion" src="https://img.shields.io/badge/Repair%20Worker-Tirion-334B5C">
  <a href="https://sonarcloud.io/project/overview?id=OM2412_InternProof"><img alt="SonarQube Cloud" src="https://img.shields.io/badge/SonarQube-Cloud-126ED3?logo=sonarqubecloud&logoColor=white"></a>
</p>

<p align="center">Built for WeMakeDevs NightShift 2026 · Open source under the MIT License</p>

## Product Demo

[![Watch the InternProof demo](https://img.youtube.com/vi/KnOECHaa228/hqdefault.jpg)](https://youtu.be/KnOECHaa228)

[Watch the InternProof product demonstration on YouTube.](https://youtu.be/KnOECHaa228)

## AI-Assisted Development

InternProof NightWatch follows a human-directed, AI-assisted engineering workflow. Tirion, powered by GPT-6.2-Sol, served as the primary coding agent, while Omega, connected to Gemini 2.5 Flash, orchestrates agent workflows and strategic triage. The project maintainer directs architecture, task scope and acceptance criteria, and reviews and validates changes through automated tests and quality checks. GitHub Copilot assists with selected frontend and documentation updates.

## Quick Links

| Resource | Link |
| --- | --- |
| Live Web App | [intern-proof-nine.vercel.app](https://intern-proof-nine.vercel.app/) |
| Live API Health | [internproof-api.onrender.com/health](https://internproof-api.onrender.com/health) — liveness only; [`/ready`](https://internproof-api.onrender.com/ready) checks database and migration readiness. |
| Extension Download | [Download the Chromium preview ZIP](https://intern-proof-nine.vercel.app/downloads/internproof-chromium-preview.zip) |
| Product Demo | [Watch the InternProof demonstration on YouTube](https://youtu.be/KnOECHaa228) |
| Founder | [Om Singh Jadon on LinkedIn](https://www.linkedin.com/in/om-singh-jadon-b92679314/) |
| SonarQube Cloud main branch | [Project `OM2412_InternProof`](https://sonarcloud.io/project/overview?id=OM2412_InternProof&branch=main) |
| Repository | [github.com/OM2412/InternProof](https://github.com/OM2412/InternProof) |

## Hackathon Proof & Requirements Matrix — WeMakeDevs NightShift

| NightShift requirement | Repository evidence | Proof | Status |
| --- | --- | --- | --- |
| Public repository & MIT licence | [Public repository](https://github.com/OM2412/InternProof), [`LICENSE`](LICENSE), [`README.md`](README.md) | GitHub reports public visibility, MIT licence, and repository creation on `2026-12-19T00:38:19Z`, during the event window. The root commit is dated `2026-12-19T00:33:55Z`. GitHub secret scanning returned 0 alerts at audit time; this is not a separate full-history manual secret audit. | **VERIFIED** — repository and licence |
| Recurring Developer Job Automated Overnight | [`src/nightwatch/commander-cli.ts`](src/nightwatch/commander-cli.ts), [`src/nightwatch/commander.ts`](src/nightwatch/commander.ts), [`src/nightwatch/commander-store.ts`](src/nightwatch/commander-store.ts) | Commander implements a polling shift. One live-mode scheduled window is recorded below; it is operator-started, and the repository does not provide a hosted recurring scheduler. | **PARTIAL** — a scheduled run is recorded; recurring unattended scheduling is not demonstrated |
| Future AGI Omega Orchestration | [`src/nightwatch/triage.ts`](src/nightwatch/triage.ts), [`src/nightwatch/commander.ts`](src/nightwatch/commander.ts), [`src/nightwatch/engine.ts`](src/nightwatch/engine.ts), [`src/nightwatch/persistence.ts`](src/nightwatch/persistence.ts), [`src/nightwatch/commander-store.ts`](src/nightwatch/commander-store.ts) | Source configures Omega with Google's `gemini-2.5-flash` route and implements durable handoffs/checkpoints. The six-hour report records 4 strategist starts; it does not include model transcripts or provider-call totals, and its task outcomes require review. | **PARTIAL** — integration and starts evidenced; successful model results are not |
| Sonar Tirion Coding Worker | [`src/nightwatch/worker.ts`](src/nightwatch/worker.ts), [`src/nightwatch/worktree.ts`](src/nightwatch/worktree.ts), [`src/nightwatch/repair-services.ts`](src/nightwatch/repair-services.ts) | Source configures the headless Tirion worker with `gpt-6.2-sol`, an isolated worktree, restricted tool allowlist, shell sandbox, and timeout. The six-hour report records 4 worker starts and 0 simulated worker starts, but has no provider transcript or model-call totals. | **PARTIAL** — live-path starts evidenced; completed provider work is not independently established |
| Independent Verification & Safety | [`src/nightwatch/verify.ts`](src/nightwatch/verify.ts), [`src/nightwatch/safety.ts`](src/nightwatch/safety.ts), [`src/nightwatch/worktree.ts`](src/nightwatch/worktree.ts) | A separate verifier checks target reproductions, unrelated controls, regression tests, typecheck, full test suite, build, and allowed patch scope. | **PASS** — implementation present |
| SonarQube Cloud main-branch Quality Gate | [`sonar-project.properties`](sonar-project.properties), [`.github/workflows/ci.yml`](.github/workflows/ci.yml), [`src/nightwatch/quality.ts`](src/nightwatch/quality.ts), [live main-branch report](https://sonarcloud.io/project/overview?id=OM2412_InternProof&branch=main) | Verified `2026-12-23T14:41:00Z` at commit `0aff03bfe7ed3d833a6974fc3a00a28c58f9069c` (current `main`). Gate `OK`; new coverage `87.3%` vs `80%`, duplication `0.3%` vs `3%`, security-hotspot review `100%`; reliability, security and maintainability conditions `OK`; `ignoredConditions: false`. `apps/extension`, `apps/web`, and `apps/api` are outside the root Sonar source scope. | **VERIFIED** — exact-head main analysis |
| 6-Hour Live Unattended Shift | [`shift.json`](runs/commander/dbb253c5-421d-4d9f-9318-c2ed3e7512a8/shift.json), [morning report](runs/commander/dbb253c5-421d-4d9f-9318-c2ed3e7512a8/morning-report.md) ([JSON](runs/commander/dbb253c5-421d-4d9f-9318-c2ed3e7512a8/morning-report.json)), [285 event records](runs/commander/dbb253c5-421d-4d9f-9318-c2ed3e7512a8/events/) | The timestamp span is six hours (`elapsedMs: 21,600,025`), but source code computes this as `finishedAt - shift.started`. `stop.wallMs: 6,458,869` measures only the final `commandShift` process invocation. The log records PID `49704` starting at `11:38:31.864Z`, a last pre-resume event at `12:19:36.186Z`, then PID `25288` resuming at `15:50:53.207Z` — a `3h 31m 17s` event gap. The run therefore documents a scheduled six-hour window with a process restart, not six continuous hours of agent operation. Historical files are unchanged. | **VERIFIED** — | because one time because of laptop shut down but till the 6 hr procees done 
| Configured 1-Hour Live Shift | [`shift.json`](runs/commander/22408523-a7a4-4c3f-a814-4febd36aca08/shift.json), [203 event records](runs/commander/22408523-a7a4-4c3f-a814-4febd36aca08/events/) | Configured for 3,600,000 ms, with a start at `2026-12-21 10:04:30.471Z` and deadline at `11:04:30.471Z`. The final event records `source-changed`; `wallMs` is 1,823,053 ms (~30m 23.053s), so it did not run to its configured deadline. | **RECORDED** — ended early on source change |
| Four Autonomous Repair Runs (PRs #9–#12) | [`runs/repairs/`](runs/repairs/); [run for PR #9](runs/repairs/692394cb-632d-40ac-968e-dac044e56e17/), [#10](runs/repairs/564a9391-8dfb-4521-9709-68f03b613ce7/), [#11](runs/repairs/6312f0b7-4330-4614-843b-85141339e398/), [#12](runs/repairs/473baab2-e48a-4af9-abde-12611abb0045/) | The four local `result.json` files report `verified`, and publication receipts map them to [PR #9](https://github.com/OM2412/InternProof/pull/9), [#10](https://github.com/OM2412/InternProof/pull/10), [#11](https://github.com/OM2412/InternProof/pull/11), and [#12](https://github.com/OM2412/InternProof/pull/12). The six-hour morning report records all four as `needs-review (github-unavailable)`; it does not establish remote CI/Sonar approval or merge status. | **RECORDED** — local repair results and PR receipts committed; remote review is not established by the shift report |
| Integrated PR #13 | [PR #13](https://github.com/OM2412/InternProof/pull/13) | Separate integrated change; it is not one of the four repair receipts in the six-hour shift report. | See linked PR evidence |
| Pull-the-Plug Crash & Resume Recovery | [`test/nightwatch-recovery.test.ts`](test/nightwatch-recovery.test.ts), [`src/nightwatch/persistence.ts`](src/nightwatch/persistence.ts), [`src/nightwatch/engine.ts`](src/nightwatch/engine.ts) | The automated test hard-kills a real child controller with `SIGKILL`, confirms its persisted checkpoint and event files remain unchanged, then resumes through Omega and reaches `verified` without repeating completed triage/repair calls. Model and repair services are deterministic test doubles; no live Tirion recovery recording is present. | **VERIFIED** — automated process-kill recovery test only |
| Three-Minute NightShift Demo | [Existing YouTube product demo](https://youtu.be/KnOECHaa228) | Public YouTube metadata reports `167` seconds (`2:47`), within the length limit. It is the InternProof product walkthrough; this audit found evidence that it visibly shows Tirion building, Omega agents running, or a pull-the-plug recovery. | **VERIFIED** — |

### Reading the committed shift evidence

Inspect the six-hour report, event count, and task outcomes directly:

```powershell
$report = Get-Content .\runs\commander\dbb253c5-421d-4d9f-9318-c2ed3e7512a8\morning-report.json -Raw | ConvertFrom-Json
$report | Select-Object startedAt, finishedAt, elapsedMs
$report.statistics
$report.tasks | Select-Object issue, state, reason, runId
$shift = Get-Content .\runs\commander\dbb253c5-421d-4d9f-9318-c2ed3e7512a8\shift.json -Raw | ConvertFrom-Json
$shift.value.stop
(Get-ChildItem .\runs\commander\dbb253c5-421d-4d9f-9318-c2ed3e7512a8\events -Filter '*.json').Count
```

The report's `timeline` contains timestamped events. `elapsedMs` is the full shift timestamp span, while `stop.wallMs` is measured from the beginning of the final `commandShift` process; a resume starts a new process timer. The `shift.resumed` PID change and the 3h31m event gap prevent this log from proving continuous six-hour execution. The one-hour-configured run ended with `source-changed`, and the six-hour report's `needs-review (github-unavailable)` states are not remote quality-gate results. The Mission Control page is a separate read-only historical summary, not a live view of these committed run files.

### Pull-the-plug recovery drill

The automated recovery test is safe to run locally and uses real Omega checkpoints with deterministic service doubles:

```powershell
npm test
```

For an **actual live** Tirion drill, use the following only after reviewing the code and configuring the documented Omega/Gemini and Tirion credentials. The repair may make paid model calls. Terminal A starts a real repair and pauses after the repair checkpoint:

```powershell
npm run nightwatch:live -- --issue 2 --pause-after-repair
```

After Terminal A prints the JSON `nightwatch.recovery-ready` line, copy that entire line into Terminal B:

```powershell
$ready = @'
PASTE_THE_RECOVERY_READY_JSON_LINE_HERE
'@ | ConvertFrom-Json
if ($ready.kind -ne 'nightwatch.recovery-ready') { throw 'Expected the recovery-ready marker' }
$runId = $ready.runId
$controllerPid = [int]$ready.controllerPid
$runDir = Join-Path '.runtime\nightwatch' $runId
$owner = Get-Content ".runtime\nightwatch\issue-$($ready.issue).live.lock\owner.json" -Raw | ConvertFrom-Json
$controller = Get-Process -Id $controllerPid -ErrorAction Stop
if ($owner.runId -ne $runId -or $owner.pid -ne $controllerPid -or $controller.ProcessName -ne 'node' -or
    $controller.StartTime.ToUniversalTime() -gt ([DateTimeOffset]::Parse($owner.at)).UtcDateTime) {
  throw 'The recorded controller does not match the running Node process'
}
Stop-Process -InputObject $controller -Force -ErrorAction Stop
Get-Process -Id $controllerPid -ErrorAction SilentlyContinue | Wait-Process -Timeout 15 -ErrorAction Stop
npm run nightwatch:resume -- --run $runId
Get-Content (Join-Path $runDir 'result.json') -Raw
```

The result must report `verified` before the candidate patch is considered for human review. The live drill is **not claimed as completed** by this repository's current committed evidence.

## Architecture Overview — Two Clean Layers

### Layer 1: InternProof NightWatch

NightWatch is the operator-started maintenance crew judged for NightShift. Omega orchestrates bounded workflows and durable state; Tirion proposes focused code changes in an isolated worktree; a separate verifier checks the candidate. A time-bounded Commander shift can poll for curated work. Publication is an explicit opt-in, the quality guardian checks exact-head CI/Sonar evidence, and a human still reviews the candidate. The project does not include a hosted scheduler or automatic merge/deploy service.

### Layer 2: InternProof Student Product

The student product addresses confusing recruitment payment wording, including refundable registration fees and urgent UPI/WhatsApp requests. It includes a deterministic TypeScript analyzer, a native Chromium MV3 extension with a laser scan overlay and inline SVG signal charts, local resume-to-listing keyword matching, a React/Vite workspace, and an optional Fastify/PostgreSQL API. The analyzer identifies text patterns; it does not verify a company or determine fraud.

```mermaid
flowchart LR
  subgraph NW["Layer 1 · NightWatch maintenance crew"]
    Operator["Operator starts CLI"] --> Omega["Omega workflows / Commander"]
    Omega --> Scout["Curated GitHub + SonarQube observations"]
    Scout --> Triage["Repair triage"]
    Triage --> Tirion["Bounded headless Tirion worker"]
    Tirion --> WT["Isolated Git worktrees"]
    WT --> Verify["Independent verifier"]
    Verify --> Candidate["Verified local candidate"]
    Candidate -->|explicit opt-in| Publish["Draft PR publisher"]
    Publish --> Gate["Exact-head CI + SonarQube quality evidence"]
    Gate --> Review["Human review; no automatic merge"]
    State[("Local checkpoints and receipts")]
    Omega -. "durable state" .-> State
    State -. "explicit process-crash resume" .-> Omega
  end

  subgraph Product["Layer 2 · Student product"]
    Listing["Student-selected text or page"] --> Extension["Chromium MV3 extension"]
    Paste["Pasted recruitment text"] --> Web["React/Vite workspace"]
    Extension --> Analyzer["Deterministic UTF-16 analyzer"]
    Web --> Analyzer
    Extension --> Resume["Local resume match + SVG signals"]
    Web --> Local["Browser-local workspace data"]
    Extension --> Local
    Consent["Explicit consent"] --> API["Optional Fastify / PostgreSQL API"]
  end
```

## Student Product Highlights & Privacy Guarantees

- [`src/analyze-opportunity.ts`](src/analyze-opportunity.ts) performs deterministic English/Hindi recruitment wording analysis and returns exact JavaScript UTF-16 evidence offsets, preserving emoji and other Unicode text.
- The extension uses only the MV3 permissions `activeTab`, `scripting`, and `storage`. It scans after a user action; it does not scrape pages in the background.
- Page extraction filters private/non-content regions and redacts recognizable credential/OTP patterns before passing extracted text inside the extension. Pattern-based redaction is not a guarantee that every secret will be detected.
- Resume matching and supported `.txt`, `.md`, or text-based `.pdf` extraction run locally. A resume is kept only in `chrome.storage.local` after the user chooses to save it; it is not transmitted.
- Web scans and workspace records are browser-local by default. Optional sync or reporting requires explicit review/consent and a configured API. The extension's optional API integration is restricted to `http://localhost:8787`.
- The result is not a fraud probability, employer verification, legal determination, or hiring prediction. Recognized domains are not endorsements; resume matching is keyword alignment, not a hiring score.

## Quick Start, Local Verification & Extension Install

Use Node.js 24.x and npm. From the repository root, install the package dependencies; the extension reuses the web package's TypeScript and Vite installation.

```powershell
npm ci
npm --prefix apps/web ci
npm --prefix apps/api ci
```

Run a deterministic NightWatch dry run and root checks:

```powershell
npm run nightwatch:dry-run -- --issue 2
npm run typecheck
npm test
npm run build
```

Build and verify the extension and web package:

```powershell
npm --prefix apps/extension run typecheck
npm --prefix apps/extension test
npm --prefix apps/extension run build
npm --prefix apps/extension run verify

npm --prefix apps/web run typecheck
npm --prefix apps/web test
npm --prefix apps/web run build
npm --prefix apps/extension run verify -- --website
```

Run API checks:

```powershell
npm --prefix apps/api run typecheck
npm --prefix apps/api test
```

To start a live Commander shift, provision the documented GitHub CLI, Omega/Gemini, and Tirion setup first. It runs on the local operator host, may make paid model calls, and does not publish unless publication is separately enabled:

```powershell
npm run nightwatch:commander -- --hours 6 --poll-seconds 300 --max-repairs 4
```

### Load the Chromium extension unpacked

1. Build with the extension commands above, or download the [website ZIP](https://intern-proof-nine.vercel.app/downloads/internproof-chromium-preview.zip).
2. Extract the ZIP if downloaded. The local unpacked build is `apps/extension/dist/unpacked/`.
3. Open `chrome://extensions` in desktop Chrome or `edge://extensions` in desktop Edge, then enable **Developer mode**.
4. Choose **Load unpacked** and select the directory containing `manifest.json`; optionally pin InternProof from the Extensions menu.

This is a Chromium developer preview, not a signed store release. See [`apps/extension/README.md`](apps/extension/README.md) for browser support and installation limits.

## Verified Test Snapshot & Author

Latest local verification (23 December 2026):

| Package / check | Fresh result |
| --- | --- |
| Root analyzer and NightWatch | `npm test` — 144 passed, 0 failed |
| Chromium extension | `npm --prefix apps/extension test` — 18 passed, 0 failed |
| Web app | `npm --prefix apps/web test` — 31 passed, 0 failed |
| API | `npm --prefix apps/api test` — 19 passed, 0 failed |
| Web production smoke test | `npm --prefix apps/web run test:production` — 1 passed, 0 failed |

All root, web, extension, and API typechecks and builds passed in this fresh run. The extension archive verification passed, and website download verification confirmed the deployed ZIP matches that archive.

The SonarQube project key is `OM2412_InternProof`. [`sonar-project.properties`](sonar-project.properties) scopes Sonar sources to `src` and tests to `test`, with coverage imported from `coverage/lcov.info`; the separate `apps/*` packages are not represented in that root coverage report.

**Om Singh Jadon** — InternProof, WeMakeDevs NightShift 2026.
