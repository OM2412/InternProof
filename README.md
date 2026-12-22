# InternProof

InternProof is a local-first student workspace and recruitment-evidence project. It includes the pure analyzer and NightWatch repair tooling, a Vite web app, an optional PostgreSQL/OIDC API, and a Chromium developer-preview extension. It does not verify employers, issue fraud verdicts, or submit complaints on a user's behalf.

## Run locally

Use Node.js 24 and npm. The root analyzer and NightWatch checks need no accounts or API keys. The web, API, and extension are separate packages with their own lockfiles and setup instructions.

```sh
npm ci
npm run typecheck
npm test
npm run test:coverage
npm run build
```

For product packages, see [`apps/web/README.md`](apps/web/README.md), [`apps/api/README.md`](apps/api/README.md), and [`apps/extension/README.md`](apps/extension/README.md). The complete release checklist is [`docs/deployment.md`](docs/deployment.md).

The tests use Node's built-in test runner and synthetic examples. The root build writes JavaScript and type declarations to `dist/`.

## Product architecture

- **Analyzer and NightWatch:** `src/` contains the pure rule-based analyzer and the local, human-reviewed repair/monitoring workflows. NightWatch never applies, commits, pushes, merges, or deploys a candidate automatically.
- **Versioned contracts:** `apps/contracts/v1` owns DTO validation, privacy checks, typed clients, and idempotent sync coordination shared by the web app and extension.
- **Web app:** `apps/web` is a React/Vite local-first frontend. Analysis and workspace records remain in the browser unless a user explicitly approves an API sync or report action.
- **API and database:** `apps/api` is a Fastify resource server backed by PostgreSQL. OIDC access tokens, exact CORS origins, owner-qualified queries, bounded JSON requests, timeouts, and structured redacted logs protect optional private features.
- **Extension:** `apps/extension` is a Manifest V3 Chromium developer preview using `activeTab`, `scripting`, and restricted extension storage. Scans are local and user-triggered; optional private API features are explicit and currently local-API only.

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

The original repair engine covered only [GitHub issue #2](https://github.com/OM2412/InternProof/issues/2). Section 07A now supports the five curated issues #2–6. Repair intake uses local synthetic fixtures; it does not download issue text, comments, attachments, or student data. Installing or testing NightWatch does not repair the analyzer.

```powershell
npm run nightwatch:dry-run -- --issue 2
```

Dry-run runs the real Omega workflow and writes checkpoints and events. The triage answer is deterministic and simulated: it does not start Gemini, Tirion, a repair worktree, or patch verification. Tests also exercise the live workflow graph with simulated services; passing these tests is not a live repair result.

To check live Gemini triage without starting a repair, use Omega CLI **1.5.0** with Google authentication already configured:

```powershell
npm run nightwatch:triage-preflight -- --issue 2
```

The **triage** preflight reads the committed analyzer with local Git and probes it in a temporary directory before making one live model call via `omega run --spec` with `--backend google --model gemini-2.5-flash`. It reports only the validated `repair` or `decline` decision. Failed baseline probes stop before inference; an Omega error or invalid response fails without retry or echo fallback. It does not invoke Tirion, create a repair worktree or lock, or change the repository. `NIGHTWATCH_OMEGA_ENTRY` can point to the absolute Node entry point (e.g. `omega-launch.cjs`) if `omega` is not on `PATH`.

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

The live graph checks the triage decision before creating detached worker and verification worktrees from committed `HEAD` in an isolated local clone. Tirion has workspace access, a time limit, no shell or subagents in its tool allowlist, and `fail-on-ask`. NightWatch accepts only changes to `src/analyze-opportunity.ts` and the selected issue's dedicated regression file. The verifier installs locked dependencies without lifecycle scripts and runs test and build scripts with Node filesystem permissions. These guards are not a general-purpose OS sandbox for hostile patches; review a verified candidate before applying it.

Runtime output is ignored under `.runtime/nightwatch/<runId>/`. `checkpoints/` holds the actual Omega snapshots, `events/` holds timestamped JSON records without transcripts or raw process output, and `result.json` records the run outcome and completed steps. Worker failures record only their status, exit code when available, and a known failure category, not raw output or environment values. Use `candidate.patch` only when `result.json` says `verified`. No patch is automatically applied, committed, pushed, or merged. Local checks do not establish a SonarQube quality-gate result.

## Section 05.3: Feedback-driven repair verification

Independent evaluation of the first repair surfaced a false positive: a payment to confirm a seat on a shuttle bus is not evidence of a recruitment fee. The verifier now checks that example and other unrelated payment requests separately from the six existing positive cases. The positive classifications and exact UTF-16 span checks are unchanged. The negative cases must return `insufficient evidence`; a failure blocks candidate patch output even if all positives pass.

Tirion receives both sets as acceptance criteria. Since Section 08B, the Strategist also receives both sets with their committed-baseline observations.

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

A successful drill shows the same `runId`, a new Omega attempt linked to `$ready.checkpointId`, and `verify` and `output` started on the resumed attempt. There should be just one `effect.started` event each for `prepare` and `repair` across the whole run. Inspect `events/`, `attempts/`, and the original checkpoint before using `candidate.patch`; only a `verified` result authorizes manual review of the patch. The command does not apply or publish it.

### What can be recovered

- Resume is explicit and local to the same runtime directory, source Git `HEAD`, workflow/receipt version, and host. The issue lock and exclusive controller claims prevent competing runs. A live or unqueryable PID is treated as active; PID reuse can require manual inspection.
- A valid nonterminal checkpoint with a saved triage decision can continue. A stage that never started can run. If an effect completed and its receipt reached disk before Omega saved the next checkpoint, Omega may re-enter that node, but NightWatch returns the recorded result without repeating the worktree, worker, or verifier operation. Recovery revalidates existing worktree bindings, detached heads, the base and expected change state; it does not rebuild the worktrees. If verification was already recorded, recovery checks the saved patch digest.
- An interrupted `prepare`, `repair`, or `verify` with a start receipt but no completion receipt requires manual reconciliation. The controller's death does not prove its subprocesses stopped. Recovery does not replay unfinished triage, legacy Section 04/05 runs, failures, or terminal checkpoints. A kill after the terminal checkpoint but before `result.json` can leave a lock and no verified result; do not use the patch in that case.
- On rejection, retain the lock, records, and worktrees. Inspect `owner.json`, `controllers/`, `effects/`, and the retained worktrees. Before manually retiring a lock, confirm that all controllers and subprocesses have stopped and review or discard the candidate. Do not edit receipts or checkpoints to bypass a rejection.
- This is single-host **process-crash** recovery on a local filesystem with atomic file publication and hard links (e.g. NTFS). Checksums detect accidental corruption, not malicious local modifications. Host power loss, unsupported filesystems, a moved runtime directory, and distributed ownership are outside the guarantee.

The regression suite hard-kills and restarts real Node controllers using the installed Omega SDK with deterministic service doubles. It tests native continuation and safety refusals, not live Gemini/Tirion or a live candidate. The restricted verifier's nested `npm test` skips the child-process tests because that verifier deliberately forbids child processes. Run `npm test` from the normal workspace to exercise them. A completed live run alone does not prove recovery. The Section 06 live pull-the-plug drill was demonstrated separately; Section 07A does not rerun a paid drill.

## Section 07A: Multi-issue crew and read-only Scout

| Role | Implemented in 07A |
| --- | --- |
| Scout | A separate, read-only Omega workflow queries public GitHub and SonarQube Cloud metadata and prints a sanitized discovery report. |
| Strategist | The existing tool-free Omega/Gemini assessment receives only the selected local task and returns `repair` or `decline`. |
| Repair Engineer | The existing Omega-supervised Tirion worker receives only local fixtures and the selected two-file edit scope. |
| Quality Guardian | The isolated verifier checks the target independently, compares unrelated task fixtures against the same base, and enforces the existing local quality checks. |
| Commander | The manual CLI, per-task locks, effect receipts and native Omega resume exist; a durable scheduler and Scout-to-repair orchestration do not. |

The immutable registry is the only source of repair tasks. It covers [#2 shortlist/orientation](https://github.com/OM2412/InternProof/issues/2), [#3 employer-paid fees](https://github.com/OM2412/InternProof/issues/3), [#4 refunds](https://github.com/OM2412/InternProof/issues/4), [#5 warnings](https://github.com/OM2412/InternProof/issues/5), and [#6 unrelated registration fees](https://github.com/OM2412/InternProof/issues/6). The #2 fixtures include the previous shuttle bus case and unrelated event/movie seat booking. No production analyzer logic was changed in this section. The five `test/nightwatch-issue-N.test.ts` files start with contrast cases that pass the base analyzer; a repair must add regression coverage for its defect and satisfy the independent target fixtures.

```powershell
npm run nightwatch:scout                    # Live, saved gh login; public Sonar main
npm run nightwatch:scout -- --pr 8           # Live reads; Sonar PR #8 only
npm run nightwatch:scout -- --offline        # Simulated data; no network or model
npm run nightwatch:dry-run -- --issue 4      # Simulated repair orchestration; no model
npm run nightwatch:live -- --issue 4         # Manual, paid model calls after review
npm run nightwatch:resume -- --run $runId --issue 4  # Optional expected issue guard
```

Scout reads only `api.github.com` for `OM2412/InternProof` issue metadata and `sonarcloud.io` for project `OM2412_InternProof`. Section 08A describes CLI authentication, transport limits, and throttling. A PR request never falls back to main. The stdout JSON includes scan timestamps, scope, per-source errors and each task's eligibility. A successful empty findings list is distinct from a partial or unavailable result. Exit codes: `0` complete observation (including a retrieved red gate), `1` incomplete, `2` invalid usage.

Scout itself does not queue or dispatch anything. Open curated issues are eligible for selection; all Sonar findings are `needs-review`. `--offline` reports `mode: "offline-simulated"`, never a real quality-gate result. Issue or finding text, remote URLs, comments and personal metadata are not passed to models, commands or patch automation. The two APIs are independent observations, not an atomic snapshot.

For a candidate, the Guardian accepts only `src/analyze-opportunity.ts` and the selected `test/nightwatch-issue-N.test.ts`. It runs all 11 original analyzer tests and checks the target's locally authored reproductions and controls, including exact UTF-16 slices for non-null evidence. For other tasks it compares independent probes of the pristine committed analyzer and candidate in separate processes: an unchanged existing failure or an improvement is allowed, but a new or changed failure blocks the patch. It also requires the dedicated regression tests, typecheck, full test suite and build. Output stays local and requires human review; the live Sonar Scout reports the existing analysis, not the quality gate for an unsubmitted candidate.

Resume reads the issue and task fingerprint from the sealed run manifest and verifies them against the selected registry entry and checkpoint. The same issue lock prevents a duplicate controller while its repair is running; separate issues have separate isolated checkouts, not coordinated merge order. Older active checkpoints from the issue-2-only workflow are incompatible and fail closed without migration or rewriting the historical run directories. Existing completed history remains inspectable.

## Section 07B: Commander shifts

```powershell
npm run nightwatch:commander -- --offline
npm run nightwatch:commander -- --hours 6 --poll-seconds 300 --max-repairs 4
npm run nightwatch:commander -- --hours 6 --poll-seconds 300 --max-repairs 4 --publish --base-branch main
npm run nightwatch:commander -- --status $shiftId
npm run nightwatch:commander -- --resume $shiftId
# Add --offline to status/resume for a simulated shift ID.
# Add --publish again to resume if the shift was originally publication-enabled and writes are still intended.
```

A live shift can call paid models; the offline command never does. A new live shift with `--publish` must pass Commander's own read-only readiness check before launch (see Section 08B). Offline uses the real Omega tool graphs, deterministic data and a virtual clock over three cycles. Its fake patch is not a Git patch. Simulated records are separate from live records, and repeated offline shifts still respect their simulated reservation history. A simulation does not qualify a real six-hour shift. This implementation was tested without launching a paid repair, a six-hour shift or remote writes.

### Scheduling and recovery

The Commander pins committed `HEAD`, assigns a shift ID (printed at startup), and runs real Omega handoffs: **Scout → Commander → repair workflow → Publisher → Quality Guardian**. The nested repair workflow still uses the Strategist (Gemini), Repair Engineer (Omega-supervised Tirion) and independent verifier. Scans on later cycles are fresh authenticated GitHub and public SonarCloud reads, not generated work. Only open curated issues can dispatch after a complete scan. Priority favors misleading classifications and reproducible failures; the configured cap `--max-tasks` (default 5) limits admitted tasks, while `--max-repairs` (0–5) limits attempted repairs per shift. Concurrency is fixed at one (`--max-workers 1`). Poll delays begin after each cycle and back off on failures or rate limits; after three consecutive failures the breaker opens until a later probe. Repair never runs repeatedly against an unchanged revision: one reservation per issue and pinned commit, including across shifts. Budget exhaustion leaves remaining eligible tasks queued while polling continues.

Logs under `.runtime/nightwatch/commander/<shiftId>/events/` record timestamped handoffs and transitions (`discovered`, `queued`, `running`, `locally-verified`, `awaiting-gate`, `gate-passed`, `gate-failed`, `declined`, `blocked`, `needs-review`). The original repair records and task locks remain separate and untouched by queue bookkeeping. Only one Commander per live runtime can own the queue. The durable worker fence survives a controller crash so a potentially orphaned worker cannot overlap a new Commander worker. Resume reads a verified terminal receipt if present; otherwise it uses the existing native task resume if the recorded checkpoint and receipts permit it. Ambiguous interruptions are blocked, not re-run. An uncertain worker can fence future shifts until human reconciliation: preserve the ledger, confirm the original process and descendants have stopped, and review the task before retiring the incident. There is no automatic fence reset. Do not run manual repairs concurrently with Commander.

The shift uses its original deadline after restart; it does not extend the window or start new repair work after it. Network and subprocess deadlines are bounded. Final cleanup/reporting can finish after the dispatch deadline. If Git `HEAD` changes, the controller stops dispatching. Keep the same checkout and clock when resuming. A missing or failed receipt never becomes a successful repair.

### Publication and quality evidence

Default operation is local-only. `--publish` opts in to a separate trusted process; neither model nor worker can call it. It requires `gh` on `PATH`, an active GitHub.com login usable without prompts, and write permission for repository contents and pull requests in `OM2412/InternProof`. Configure authentication outside NightWatch. The live repair itself separately needs the configured Omega/Gemini backend and Tirion Build provider described above. Publication also requires a complete authenticated Scout observation in the current cycle. Missing or expired GitHub authentication blocks new repair dispatch in a publication-enabled shift and blocks publication, without discarding verified local work or falling back to anonymous reads.

The Publisher checks the run, base, approved files and verified SHA-256, and applies the patch in an isolated checkout. `--base-branch` must actually point to the pinned revision at publication time. Only a new `nightwatch/candidate/…` ref and a draft PR may be created, using fixed GitHub CLI calls. It never overwrites a branch, force-pushes, merges, or edits PR #8. It records an intent before remote mutation and checks the existing branch and PR by exact identity on restart. When a write cannot be confirmed it preserves the intent instead of blindly creating another PR. Repository rules may reject publication; this is reported, never bypassed.

The Guardian requires the exact candidate head on an open same-repository PR, a trusted CI workflow revision, successful typecheck/tests/build and Sonar scan-and-wait steps for that run, a matching PR-scoped green gate, and unchanged head and CI evidence on recheck. The public Sonar status endpoint alone cannot identify a commit; the trusted exact-head CI scan-and-wait is the correlation. Missing, stale, failed, foreign or inconsistent evidence cannot promote a candidate. A changed workflow must be reviewed before updating the trusted CI contract. Unsupported and inconclusive Sonar findings go to human review; there is no autonomous Sonar-to-Tirion rerouting. Human review remains mandatory even after a gate passes.

### Morning report

`--status` shows the durable history for the chosen shift. A finished shift writes `morning-report.json` and `morning-report.md` alongside its events. Reports distinguish idle waiting, successful and incomplete polls, dispatch attempts, recovered receipts, API failures and gate evidence. They include observed patch digests, run IDs, PR/CI links and timestamps. Elapsed live time is measured from original shift start to finish (including downtime if resumed); simulated time is separate. The controller counts local model/worker invocation starts, not provider-internal calls. Provider totals and cost are labelled unavailable. No report is published externally.

Arbitrary GitHub issue intake, private discovery and unattended reconciliation of uncertain effects remain unsupported.

## Section 08A: Authenticated monitoring and shift preflight

Live Scout and Commander use the saved active `github.com` login for `OM2412`, verified through `GET /user`. Neither uses `gh auth token` nor reads or exports the saved credential. A local, non-interactive `gh api --hostname github.com --method GET --include` subprocess handles fixed paths and bounded query parameters for `OM2412/InternProof`. The subprocess receives a minimal environment with no token, proxy, or debug overrides; it uses the normal GitHub CLI config location. No generic authenticated tool is registered with Omega or Tirion. Only normalized observations and status codes enter reports. GitHub authentication is never sent to SonarQube: Sonar uses separate anonymous HTTPS GETs with credentials omitted and redirects refused. `--offline` bypasses both transports, CLI authentication and paid providers.

GitHub and Sonar monitoring requests default to 20 seconds and are capped at 20 seconds. Smaller explicit timeouts still apply, and requests are clipped to the time remaining before the original shift deadline or the preflight deadline. GitHub CLI output is bounded, its parsed body is capped at 256 KiB, and malformed/oversized output is rejected. Sonar keeps its streamed 256 KiB cap and five-page limit; the Guardian requires complete GitHub lists within its fixed 20-row limit. NightWatch never follows provider-supplied URLs or pagination links and rejects 3xx responses it sees. **`gh api` has no no-redirect switch:** GitHub CLI can follow a redirect internally before returning its final response. The application allowlist constrains initial requests, not CLI-internal hops or behavior. The subprocess trusts the installed CLI, host credential store and CLI settings, including any local refresh configuration; use a trusted installation and leave CLI refresh logging disabled.

Scout and the Guardian share a 3,600-command monitoring budget per shift. A reservation is recorded before each CLI request, so a crash or uncertain command cannot reset the budget. HTTP 429, recognized 403 throttling, and a reported primary quota of 50 or lower pause GitHub probes. The cooldown respects reported reset/retry times when applicable and is saved without credential data. Commander backs off polling on failures, never waits past the original shift deadline, and can continue independent Sonar discovery after the repair budget is exhausted or GitHub is unavailable. Reports distinguish `authenticated`, `anonymous` (direct public library reads), `unavailable`, and `simulated` observations. A missing CLI, wrong account, or expired login is a failure, not an anonymous fallback. Re-authenticate outside NightWatch and let a later poll recheck. The quota is a local guard: it cannot reserve GitHub's shared account quota or account for other clients or unpublished secondary limits. Publication has its own existing trusted CLI checks and does not share the monitoring-command count.

Before starting a live shift, from the clean committed checkout of the target revision, run:

```powershell
npm run nightwatch:shift-preflight -- --base-branch feat/omega-repair-engine
```

The preflight has a total window of 300 seconds. The command returns a JSON `ready` or `blocked` result with individual checks; exit codes are `0` ready, `1` blocked, and `2` invalid arguments. It verifies the CLI login and repository access, compares committed local `HEAD` to the live GitHub branch tip without fetching, runs live curated issue and public Sonar main discovery, inspects observed quota, and checks Node 24, Omega CLI/Core 1.5.0, and Tirion `--version` via the existing worker supervisor. This is a read-only check: no shift or repair store, paid inference, repair, remote mutations, or merges. It does not test model credentials by calling providers or prove write permissions by attempting publication. The Sonar discovery check tests availability, not whether the main gate is green.

If PR #7 is open, the preflight exercises the existing Guardian with its observed head and its latest associated CI run's historical base SHA, independently pinning the PR's current base as well. Missing or failing exact-head evidence blocks the preflight; a confirmed closed PR is skipped. A passing historical exercise is evidence only for that PR and head. It does not attest to final `main`, the selected base branch, or a future candidate. Human review remains required, and nothing is merged automatically.

## Section 08B: Evidence-grounded Strategist and mandatory preflight

Before live triage, NightWatch reads `src/analyze-opportunity.ts` from the pinned Git commit, not from the working tree or a worker checkout. A restricted local Node probe runs the selected task's registered synthetic reproductions, acceptance variants, and controls. The tool-free Strategist receives the trusted objective, exact expected and observed classifications and UTF-16 evidence spans (or `null`), and mismatch flags. It receives no analyzer source, explanation text, remote issue content, or credentials. A failed or malformed probe blocks triage before inference. The independent verifier still checks a candidate against the unchanged acceptance criteria.

A false positive is a valid repair target even when the text contains no applicant payment obligation, as with an employer-paid fee misclassified as a demand. Gemini can still decline unsafe, ambiguous, or already-correct tasks. The response remains strictly `{"decision":"repair"}` or `{"decision":"decline"}`; NightWatch does not retry to get a different decision.

For every new publication-enabled live shift, Commander reruns the read-only **shift** preflight internally. An earlier standalone result or a PowerShell command sequence cannot bypass it. A blocked or unavailable check prints a sanitized JSON refusal and exits nonzero before creating a shift or starting repair or publication; where available it names the failed checks. Commander also rejects a source revision that changed between the check and shift creation. The check does not call a model or launch a repair worker (`tirion --version` only), and readiness remains a point-in-time observation, not proof of model or write access. Offline simulation, local-only shifts, read-only status, and recovery do not run this new-start gate. Resume retains its original deadline and existing reconciliation rules.

The product packages are intentionally separate from the root NightWatch package. There is no hosted deployment, managed database, OIDC tenant, extension store listing, or autonomous production repair service in this repository. Use the package READMEs and [`docs/deployment.md`](docs/deployment.md) to distinguish local verification from production infrastructure that still needs to be provisioned.

Tirion implemented the analyzer, product packages, and NightWatch repair engine. ChatGPT assisted with planning and CI, coverage, SonarQube configuration, and production-readiness documentation.

License: MIT.

