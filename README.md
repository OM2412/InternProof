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

A crash or failed run after a write step starts leaves `.runtime/nightwatch/issue-2.live.lock` in place. There is no automatic write replay or resume. Read the lock's `owner.json`, the effect events, and the retained worktrees, and confirm the old worker has stopped and its changes have been reviewed or discarded before manually removing the lock. A lock without an owner receipt also requires manual inspection. Runtime directories are retained for inspection; remove them manually once no run uses them.

## Section 05.3: Feedback-driven repair verification

Independent evaluation of the first repair surfaced a false positive: a payment to confirm a seat on a shuttle bus is not evidence of a recruitment fee. The verifier now checks that example and other unrelated payment requests separately from the six existing positive cases. The positive classifications and exact UTF-16 span checks are unchanged. The negative cases must return `insufficient evidence`; a failure blocks candidate patch output even if all positives pass.

Tirion receives both sets as acceptance criteria. Omega triage still receives only the positive examples.

## Planned, not implemented

- Browser support
- General issue intake, scheduled repairs, and automated recovery of interrupted jobs

This project includes no website, Java backend, authentication, or browser extension.

Tirion implemented the Section 02 analyzer and tests and the Section 04 Omega-supervised repair engine. ChatGPT assisted with planning and implemented the Section 03 CI, coverage and SonarQube configuration.

License: MIT.

