# InternProof NightWatch

A Night Shift hackathon project. This section analyzes the text of an internship or job opportunity for explicit applicant-paid recruitment fees. It does not verify the claims in an opportunity or judge the organization behind it.

## Run locally

Use Node.js 24 and npm. No environment variables, accounts, or API keys are needed.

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

## Planned, not implemented

- Maintenance workflows using Omega and Tirion
- Browser support

This section includes no website, Java backend, authentication, browser extension, or autonomous repair crew.

Tirion implemented the Section 02 analyzer and tests. ChatGPT assisted with planning and implemented the Section 03 CI, coverage and SonarQube configuration.

License: MIT.

