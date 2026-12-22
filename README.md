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

> [!IMPORTANT]
> **[PENDING BEFORE SUBMISSION]** This checkout and reachable Git history contain no committed `runs/` directory or 6+ hour unattended-run logs, and no demo video link or video file was found. The website's Mission Control uses a hand-curated historical snapshot; it explicitly labels six hours as the *scheduled window*, not uninterrupted activity. Do not present that snapshot as run-log proof. Commit the real run evidence and add a real demo video of 3 minutes or less before submission.

## Quick Links

| Resource | Link |
| --- | --- |
| Live Web App | [intern-proof-nine.vercel.app](https://intern-proof-nine.vercel.app/) |
| Live API Health | [internproof-api.onrender.com/health](https://internproof-api.onrender.com/health) — liveness only; [`/ready`](https://internproof-api.onrender.com/ready) checks database and migration readiness. |
| Extension Download | [Download the Chromium preview ZIP](https://intern-proof-nine.vercel.app/downloads/internproof-chromium-preview.zip) |
| Demo Video (3 minutes or less) | **[PENDING BEFORE SUBMISSION — add the published video URL]** |
| SonarQube Cloud Dashboard | [Project `OM2412_InternProof`](https://sonarcloud.io/project/overview?id=OM2412_InternProof) |
| Repository | [github.com/OM2412/InternProof](https://github.com/OM2412/InternProof) |

## Hackathon Proof & Requirements Matrix — WeMakeDevs NightShift

| NightShift requirement | Repository evidence | Proof | Status |
| --- | --- | --- | --- |
| Recurring Developer Job Automated Overnight | [`src/nightwatch/commander-cli.ts`](src/nightwatch/commander-cli.ts), [`src/nightwatch/commander.ts`](src/nightwatch/commander.ts), [`src/nightwatch/commander-store.ts`](src/nightwatch/commander-store.ts) | Commander implements a polling shift and accepts a six-hour duration. It is operator-started and runs on that host; code is not proof of an unattended overnight run. | **PARTIAL** — execution proof missing |
| Future AGI Omega Orchestration | [`src/nightwatch/commander.ts`](src/nightwatch/commander.ts), [`src/nightwatch/engine.ts`](src/nightwatch/engine.ts), [`src/nightwatch/persistence.ts`](src/nightwatch/persistence.ts), [`src/nightwatch/commander-store.ts`](src/nightwatch/commander-store.ts) | Omega workflows coordinate handoffs; native checkpoints, sealed event/effect records, and explicit resume are implemented and covered by tests. | **PASS** — implementation and tests |
| Sonar Tirion Coding Worker | [`src/nightwatch/worker.ts`](src/nightwatch/worker.ts), [`src/nightwatch/worktree.ts`](src/nightwatch/worktree.ts), [`src/nightwatch/repair-services.ts`](src/nightwatch/repair-services.ts) | A bounded, headless Tirion worker operates in a detached worktree with a restricted tool allowlist, required shell sandbox, and execution timeout. | **PASS** — implementation present |
| Independent Verification & Safety | [`src/nightwatch/verify.ts`](src/nightwatch/verify.ts), [`src/nightwatch/safety.ts`](src/nightwatch/safety.ts), [`src/nightwatch/worktree.ts`](src/nightwatch/worktree.ts) | A separate verifier checks target reproductions, unrelated controls, regression tests, typecheck, full test suite, build, and allowed patch scope. | **PASS** — implementation present |
| SonarQube Cloud Quality Gate (“Sonar way”) | [`sonar-project.properties`](sonar-project.properties), [`.github/workflows/ci.yml`](.github/workflows/ci.yml), [`src/nightwatch/quality.ts`](src/nightwatch/quality.ts) | CI creates LCOV coverage and waits for the configured SonarQube Cloud gate; NightWatch correlates evidence to trusted exact-head CI. The public status API returned `OK` during this audit, with new coverage `87.3` against an `80` threshold. Gate name is cloud-side and not specified in repository config. `apps/extension`, `apps/web`, and `apps/api` are outside the root Sonar source scope. | **PASS** — integration and observed gate; gate name external |
| 6+ Hours Unattended Execution Proof | `runs/` — **not present or tracked**; `git log --all -- runs/` has no matching run history. Shift implementation: [`src/nightwatch/commander.ts`](src/nightwatch/commander.ts). | No committed log exists to link or establish actual start/end times, elapsed duration, poll/cycle count, or repair outcomes. The Mission Control snapshot is not a substitute. See the submission checklist below. | **MISSING** — add real logs |
| Pull-the-Plug Crash & Resume Recovery | [`test/nightwatch-recovery.test.ts`](test/nightwatch-recovery.test.ts), [`src/nightwatch/persistence.ts`](src/nightwatch/persistence.ts), [`src/nightwatch/engine.ts`](src/nightwatch/engine.ts) | Recovery test hard-kills a controller after a persisted checkpoint and verifies native resume without replaying completed work. Model/repair services are test doubles; this is not proof of a live Tirion recovery drill. | **PASS** — automated test; live drill not claimed |

### 6-hour run evidence checklist

There are currently no committed run files to inspect. NightWatch writes live Commander reports to the ignored local `.runtime/nightwatch/commander/<shiftId>/` directory; those reports are not submission artifacts until the real, reviewed evidence is deliberately committed under `runs/`. Once an actual `morning-report.json` is committed there, this PowerShell command reads its recorded start/end, elapsed time, poll counts, repair attempts, and task outcomes:

```powershell
if (Test-Path .\runs) {
  Get-ChildItem .\runs -Recurse -Filter morning-report.json | ForEach-Object {
    $report = Get-Content $_.FullName -Raw | ConvertFrom-Json
    [pscustomobject]@{
      File = $_.FullName
      StartedAt = $report.startedAt
      FinishedAt = $report.finishedAt
      ElapsedMs = $report.elapsedMs
      SuccessfulPolls = $report.statistics.successfulPolls
      IncompletePolls = $report.statistics.incompletePolls
      RepairAttempts = $report.statistics.repairAttempts
      Outcomes = (($report.tasks | ForEach-Object { "$($_.issue):$($_.state)" }) -join ', ')
    }
  }
} else {
  Write-Output 'MISSING: runs/ is absent; no committed execution evidence to inspect.'
}
```

The report's `timeline` contains timestamped events. A configured six-hour duration or a reserved request count is not evidence that a process ran continuously for six hours.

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

Final verification on 23 December 2026:

| Package | Final passing tests |
| --- | --- |
| Root analyzer and NightWatch | `npm test` — 143 passed, 0 failed |
| Chromium extension | `npm --prefix apps/extension test` — 15 passed, 0 failed |
| Web app | `npm --prefix apps/web test` — 23 passed, 0 failed |
| API | `npm --prefix apps/api test` — 19 passed, 0 failed |

All listed typechecks, builds, extension verification, and website ZIP verification also passed in the same final run.

The SonarQube project key is `OM2412_InternProof`. [`sonar-project.properties`](sonar-project.properties) scopes Sonar sources to `src` and tests to `test`, with coverage imported from `coverage/lcov.info`; the separate `apps/*` packages are not represented in that root coverage report.

**Om Singh Jadon** — InternProof, WeMakeDevs NightShift 2026.
