# InternProof NightWatch

A Night Shift hackathon project. This section analyzes the text of an internship or job opportunity for explicit applicant-paid recruitment fees. It does not verify the claims in an opportunity or judge the organization behind it.

## Run locally

Use Node.js 24 and npm. The analyzer, local tests, build, and NightWatch dry-run need no accounts or API keys.

```sh
npm ci
npm run typecheck
npm test
npm run test:coverage
npm run build
```

The tests use Node's built-in test runner and synthetic examples. The build writes JavaScript and type declarations to `dist/`.

## What is implemented

`analyzeOpportunity(text)` is a pure, rule-based TypeScript function. After building, import it from `./dist/analyze-opportunity.js`:

```js
import { analyzeOpportunity } from './dist/analyze-opportunity.js';

const result = analyzeOpportunity('To join the internship, you must pay a joining fee of ₹750.');
console.log(result.kind);           // payment demand
console.log(result.evidence?.text); // you must pay a joining fee of ₹750
```

The result includes an explanation and, when available, an exact source span with `text`, `start` (inclusive), and `end` (exclusive). Offsets are JavaScript string indices, so `text.slice(start, end)` reproduces the span exactly. The function distinguishes applicant payment demands, explicit no-fee statements, employer-paid stipend offers, and clearly priced courses. It returns `insufficient evidence` when it cannot establish any of those from the text. A detected demand takes priority over a stipend or course mentioned elsewhere in the same input.

The analyzer uses no network, models, or runtime dependencies. Its rules cover common English phrases and some Hindi-English phrasing; they can miss paraphrases, implied demands, or payment instructions that depend on other messages. A no-fee result describes a statement in the text, not a guarantee. No result is a fraud verdict or a probability score.

## CI and SonarQube

GitHub Actions runs typechecking, the existing tests with Node.js coverage, and the build on pushes to `main` and pull requests. `npm run test:coverage` writes `coverage/lcov.info`; coverage measures execution, not the accuracy of fee classification.

The workflow uses SonarQube Cloud OIDC authentication with a temporary, project-scoped token instead of a stored `SONAR_TOKEN` secret. A Sonar organization administrator must enable secretless analysis, and Automatic Analysis must be OFF before the CI scanner runs. The scanner waits for the quality gate and fails the job when the gate fails. Keep the existing quality gate and New Code baseline unchanged.

Fork pull requests run local checks but skip Sonar authentication and scanning because GitHub does not grant them OIDC credentials. Their local success is not a Sonar quality-gate result. The workflow never merges code automatically.

- [GitHub Actions](https://github.com/OM2412/InternProof/actions)
- [SonarQube Cloud project](https://sonarcloud.io/project/overview?id=OM2412_InternProof)

## Section 04: NightWatch repair engine

NightWatch accepts only [GitHub issue #2](https://github.com/OM2412/InternProof/issues/2). Intake uses two curated synthetic examples; it does not download GitHub issue text, comments, attachments, or student data. The issue itself is not fixed by installing or testing the engine.

```powershell
npm run nightwatch:dry-run -- --issue 2
```

Dry-run runs the real Omega workflow and writes checkpoints and events. The triage answer is deterministic and simulated: it does not start Gemini, Tirion, a repair worktree, or patch verification. Tests also exercise the live workflow graph with simulated services; passing these tests is not a live repair result.

To check live Gemini triage without starting a repair, use Omega CLI **1.5.0** with Google authentication already configured:

```powershell
npm run nightwatch:triage-preflight -- --issue 2
```

Preflight makes a live model call via `omega run --spec` with `--backend google --model gemini-2.5-flash`. It reports only the validated `repair` or `decline` decision; an Omega error or invalid response fails the command without falling back to echo. It uses a temporary directory, cannot invoke Tirion or Git, and creates no repair worktree, repair lock, or repository changes. `NIGHTWATCH_OMEGA_ENTRY` can point to the absolute Node entry point (e.g. `omega-launch.cjs`) if `omega` is not on `PATH`.

For a live repair on Windows, also install Tirion CLI **0.5.0.983** and make `tirion.exe` and `git.exe` available on `PATH`. Tirion uses `gpt-6.2-sol` with the saved, authenticated Build provider profile. If needed, set `NIGHTWATCH_TIRION_PROFILE` to the verified saved profile name or `NIGHTWATCH_TIRION_EXE` to the absolute executable path. Do not put API keys in NightWatch configuration.

To check worker launch without a model call or repair, run:

```powershell
npm run nightwatch:worker-preflight
```

The preflight uses the same Omega supervisor, command allowlist, and minimal sandbox environment as the repair worker. It runs only `tirion --version` in a temporary directory; it does not open a repair worktree or read or clear a repair lock. NightWatch normalizes the sandbox’s copy of `PATH` (including removing Windows trailing directory separators except at roots) and excludes relative entries. It does not change the system or shell `PATH`.

After reviewing and committing the engine, explicitly start one live repair from the repository root in a Windows terminal that permits subprocess output capture. If the host refuses subprocess creation or I/O, treat that as a failed run; do not disable sandboxing. The command is:

```powershell
npm run nightwatch:live -- --issue 2
```

The live graph checks the triage decision before creating detached worker and verification worktrees from committed `HEAD` in an isolated local clone. Tirion has workspace access, a time limit, no shell or subagents in its tool allowlist, and `fail-on-ask`. NightWatch accepts only a modification to `src/analyze-opportunity.ts` and a new `test/nightwatch-issue-2.test.ts`. It rejects forbidden Git changes (including ignored output) and copies just the accepted files into the separate verifier. Verification runs the original 11 tests, checks both original examples and their LF and CRLF variants for the expected classification and exact UTF-16 evidence spans, runs the new regression tests, and requires `npm run typecheck`, `npm test`, and `npm run build` to pass. Verification installs locked dependencies without lifecycle scripts and runs the test and build scripts with Node filesystem permissions. These guards are not a general-purpose OS sandbox for hostile patches; review the candidate before applying it.

Runtime output is ignored under `.runtime/nightwatch/<runId>/`. `checkpoints/` holds the actual Omega snapshots, `events/` holds timestamped JSON records without transcripts or raw process output, and `result.json` records the run outcome and completed steps. Worker failures record only their status, exit code when available, and a known failure category, not raw output or environment values. Use `candidate.patch` only when `result.json` says `verified`. No patch is automatically applied, committed, pushed, or merged. No live repair or SonarQube analysis was performed for this implementation; local checks do not establish a quality-gate result.

## Section 05.3: Feedback-driven repair verification

Independent evaluation of the first repair surfaced a false positive: a payment to confirm a seat on a shuttle bus is not evidence of a recruitment fee. The verifier now checks that example and other unrelated payment requests separately from the six existing positive cases. The positive classifications and exact UTF-16 span checks are unchanged. The negative cases must return `insufficient evidence`; a failure blocks candidate patch output even if all positives pass.

Tirion receives both sets as acceptance criteria. Omega triage still receives only the positive examples.

## Section 06: Native Omega process-crash recovery

NightWatch uses Omega Core 1.5.0's `AgentWorkflowRunner.resume` with the saved native checkpoint and the same workflow definition, following [Omega Cookbook Recipe 39](https://docs.futureagi.com/docs/omega/cookbook/39-crash-safe-workflow). The logical `runId` and run directory stay the same; each controller that enters Omega gets a separate `workflowRunId`. `attempts/` records the attempt IDs and, on resume, the checkpoint ID reported by Omega. `result.json` lists the attempts in order. Earlier events and checkpoints are retained, not replaced.

### Windows PowerShell pull-the-plug drill

Run this **after review**, from the same local repository and unchanged `HEAD` in both terminals. The first command makes real, potentially paid Gemini and Tirion calls. This is a demo flag, not a production wait state. The pause won't occur if triage declines or repair fails.

In terminal A:

```powershell
Set-Location C:\Users\omjad\Projects\InternProof
npm run nightwatch:live -- --issue 2 --pause-after-repair
```

Wait for the single JSON line with `"kind":"nightwatch.recovery-ready"`. It appears only after the repair receipt and the native **after-repair** checkpoint are durably saved. Verification has not started. Leave terminal A running. Copy the entire line into the here-string in terminal B; use the PID from this marker, not the npm wrapper, and do not reuse an old marker.

```powershell
Set-Location C:\Users\omjad\Projects\InternProof
$ready = @'
PASTE_THE_RECOVERY_READY_JSON_LINE_HERE
'@ | ConvertFrom-Json
if ($ready.kind -ne 'nightwatch.recovery-ready') { throw 'Expected the recovery-ready marker' }
$runId = $ready.runId
$controllerPid = [int]$ready.controllerPid
$runDir = Join-Path '.runtime\nightwatch' $runId
$owner = Get-Content '.runtime\nightwatch\issue-2.live.lock\owner.json' -Raw | ConvertFrom-Json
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

A successful drill shows the same `runId`, a new Omega attempt linked to `$ready.checkpointId`, and `verify` and `output` started on the resumed attempt. There should be just one `effect.started` event each for `prepare` and `repair` across the whole run. Inspect `events/`, `attempts/`, and the original checkpoint before using `candidate.patch`; only a `verified` result authorizes manual review of the patch. The command does not apply or publish it.

### What can be recovered

- Resume is explicit and local to the same runtime directory, source Git `HEAD`, workflow/receipt version, and host. The issue lock and exclusive controller claims prevent competing runs. A live or unqueryable PID is treated as active; PID reuse can require manual inspection.
- A valid nonterminal checkpoint with a saved triage decision can continue. A stage that never started can run. If an effect completed and its receipt reached disk before Omega saved the next checkpoint, Omega may re-enter that node, but NightWatch returns the recorded result without repeating the worktree, worker, or verifier operation. Recovery revalidates existing worktree bindings, detached heads, the base and expected change state; it does not rebuild the worktrees. If verification was already recorded, recovery checks the saved patch digest.
- An interrupted `prepare`, `repair`, or `verify` with a start receipt but no completion receipt requires manual reconciliation. The controller's death does not prove its subprocesses stopped. Recovery does not replay unfinished triage, legacy Section 04/05 runs, failures, or terminal checkpoints. A kill after the terminal checkpoint but before `result.json` can leave a lock and no verified result; do not use the patch in that case.
- On rejection, retain the lock, records, and worktrees. Inspect `owner.json`, `controllers/`, `effects/`, and the retained worktrees. Before manually retiring a lock, confirm that all controllers and subprocesses have stopped and review or discard the candidate. Do not edit receipts or checkpoints to bypass a rejection.
- This is single-host **process-crash** recovery on a local filesystem with atomic file publication and hard links (e.g. NTFS). Checksums detect accidental corruption, not malicious local modifications. Host power loss, unsupported filesystems, a moved runtime directory, and distributed ownership are outside the guarantee.

The regression suite hard-kills and restarts real Node controllers using the installed Omega SDK with deterministic service doubles. It tests native continuation and safety refusals, not live Gemini/Tirion or a live candidate. The restricted verifier's nested `npm test` skips the child-process tests because that verifier deliberately forbids child processes. Run `npm test` from the normal workspace to exercise them. Existing successful live runs and their checkpoints are not live crash-recovery evidence; this implementation does not include a paid live drill.

## Planned, not implemented

- Browser support
- General issue intake, scheduled repairs, and unattended reconciliation of interrupted effects

This project includes no website, Java backend, authentication, or browser extension.

Tirion implemented the Section 02 analyzer and tests and the Section 04 Omega-supervised repair engine. ChatGPT assisted with planning and implemented the Section 03 CI, coverage and SonarQube configuration.

License: MIT.

