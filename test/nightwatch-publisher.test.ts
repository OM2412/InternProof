import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import { runNightwatch } from '../src/nightwatch/engine.ts';
import { githubRepository, intake } from '../src/nightwatch/issue.ts';
import { digest, digestJson } from '../src/nightwatch/persistence.ts';
import { githubRemoteCommands, RemoteObjectConflict } from '../src/nightwatch/publisher-github.ts';
import type { CandidateRemote, RemotePullRequest } from '../src/nightwatch/publisher-github.ts';
import { publishCandidate } from '../src/nightwatch/publisher.ts';
import type { PublishCandidateInput, PublishCandidateOptions } from '../src/nightwatch/publisher.ts';
import { checkoutPaths, Git } from '../src/nightwatch/worktree.ts';

const runId = '11111111-1111-4111-8111-111111111111';
const base = 'a'.repeat(40);
const sha = 'b'.repeat(40);
const oldSha = 'c'.repeat(40);
const analyzerSha = 'd'.repeat(40);
const regressionSha = 'e'.repeat(40);
const tree = 'f'.repeat(40);
const baseTree = '1'.repeat(40);
const noOid = '0'.repeat(40);
const patch = 'synthetic patch\n';
const branch = `nightwatch/candidate/issue-2/${runId}`;
const url = `https://github.com/${githubRepository}/pull/12`;
const [analyzer, regression] = intake(2).paths;
const pull: RemotePullRequest = { number: 12, state: 'open', url, headRef: branch, headSha: sha,
  headRepo: githubRepository, baseRef: 'main', baseRepo: githubRepository };
const published = { status: 'published', receipt: { branch, sha, pr: 12, url } };

async function fixture(t: TestContext) {
  const workspace = await realpath(await mkdtemp(join(process.env.NIGHTWATCH_TEST_SCRATCH ?? tmpdir(), 'nightwatch-publisher-')));
  t.after(() => rm(workspace, { force: true, recursive: true }));
  const runRoot = join(workspace, '.runtime', 'nightwatch');
  const shiftDirectory = join(runRoot, 'commander', 'shift');
  const runDirectory = join(runRoot, runId);
  await mkdir(shiftDirectory, { recursive: true });
  const result = await runNightwatch(runRoot, 'live', 2, {
    base: async () => base,
    triage: async () => '{"decision":"repair"}',
    prepare: async (directory, commit) => checkoutPaths(directory, commit),
    repair: async () => 'dummy-session',
    verify: async (directory) => writeFile(join(directory, 'candidate.patch'), patch),
    restore: async () => { throw new Error('Unexpected restore'); },
  }, undefined, runId);
  assert.equal(result.status, 'verified');
  const input: PublishCandidateInput = { workspace, runRoot, shiftDirectory, runId, issue: 2, base, patchSha256: digest(patch) };
  const staged = { path: regression as string, mode: '100644', rawStatus: 'A', commands: [] as string[] };
  let applied = false;
  const git = new Git('git-double', async (command, argv, { cwd }) => {
    assert.equal(command, 'git-double');
    const [subcommand, ...args] = argv.slice(8);
    staged.commands.push(subcommand);
    switch (subcommand) {
      case 'rev-parse': return args[0] === '--show-toplevel' ? workspace : args[1] === 'HEAD^{tree}' ? baseTree : base;
      case 'clone': applied = false; await mkdir(args.at(-1)!); return '';
      case 'remote': assert.deepEqual(args, ['remove', 'origin']); return '';
      case 'checkout': assert.deepEqual(args, ['--detach', base]); return '';
      case 'status': return applied ? `M  ${analyzer}\0A  ${regression}\0` : '';
      case 'apply':
        applied = true;
        assert.equal(await readFile(args.at(-1)!, 'utf8'), patch);
        for (const [dir, path, contents] of [['src', analyzer, 'analyzer\n'], ['test', regression, 'regression\n']]) {
          await mkdir(join(cwd, dir));
          await writeFile(join(cwd, path), contents);
        }
        return '';
      case 'diff': return args.includes('--raw')
        ? `:100644 100644 ${oldSha} ${analyzerSha} M\0${analyzer}\0:000000 ${staged.mode} ${noOid} ${regressionSha} ${staged.rawStatus}\0${staged.path}\0`
        : patch;
      case 'cat-file': return args[1] === analyzerSha ? 'analyzer\n' : 'regression\n';
      case 'write-tree': return tree;
      case 'hash-object':
        if (args[0] === '--no-filters') return args.at(-1) === analyzer ? analyzerSha : regressionSha;
        assert.equal(await readFile(args.at(-1)!, 'utf8'),
          `tree ${tree}\nparent ${base}\nauthor InternProof NightWatch <nightwatch@internproof.invalid> 946684800 +0000\n` +
          `committer InternProof NightWatch <nightwatch@internproof.invalid> 946684800 +0000\n\nNightWatch candidate for issue #2\n\nRun: ${runId}\n`);
        return sha;
      default: throw new Error(`Unexpected Git subcommand: ${subcommand}`);
    }
  });
  const state = { refs: new Map([['main', base]]), pulls: [] as RemotePullRequest[], calls: [] as string[],
    auth: true, loseRefResponse: false, losePrResponse: false, delayPr: false };
  const remote: CandidateRemote = {
    async preflight() { state.calls.push('preflight'); if (!state.auth) throw new Error('raw auth details'); },
    async ref(ref) { return state.refs.get(ref); },
    async pullRequests() { return state.pulls; },
    async upload(candidate) {
      state.calls.push('upload');
      const intent = JSON.parse(await readFile(join(runDirectory, 'publication.intent.json'), 'utf8'));
      assert.equal(intent.sha, candidate.sha);
      assert.equal(intent.base, candidate.base);
      assert.deepEqual(candidate.blobs.map(({ path }) => path), [analyzer, regression]);
    },
    async createRef(ref, oid) {
      state.calls.push('createRef');
      assert.equal(ref, branch);
      assert.equal(oid, sha);
      assert.equal(state.refs.has(ref), false);
      state.refs.set(ref, oid);
      if (state.loseRefResponse) throw new Error('raw ref details');
    },
    async createPullRequest(ref, baseBranch, issue, id) {
      state.calls.push('createPullRequest');
      assert.deepEqual([ref, baseBranch, issue, id], [branch, 'main', 2, runId]);
      await readFile(join(runDirectory, 'publication.pr-started.json'));
      if (!state.delayPr) state.pulls.push(pull);
      if (state.losePrResponse) throw new Error('raw PR details');
    },
  };
  return { input, runDirectory, staged, state, remote, publish: (extra?: Partial<PublishCandidateInput>,
    options?: Partial<PublishCandidateOptions>) => publishCandidate({ ...input, ...extra }, { enabled: true, git, remote, ...options }) };
}

test('Publisher defaults to disabled before reading inputs or calling either transport', async () => {
  const input = new Proxy({} as PublishCandidateInput, { get: () => assert.fail('input read before opt-in') });
  assert.deepEqual(await publishCandidate(input), { status: 'unavailable', reason: 'publication-disabled' });
});

test('Publisher authenticates the original receipts and exact patch before consulting Git or GitHub', async (t) => {
  const { publish, input, runDirectory, staged, state } = await fixture(t);
  const invalid = { status: 'blocked', reason: 'invalid-candidate' };
  assert.deepEqual(await publish({ base: oldSha }), invalid);
  assert.deepEqual(await publish({ issue: 3 }), invalid);
  assert.deepEqual(await publish({ patchSha256: '0'.repeat(64) }), invalid);
  const resultPath = join(runDirectory, 'result.json');
  const result = await readFile(resultPath, 'utf8');
  await writeFile(resultPath, result.replace('"verified"', '"declined"'));
  assert.deepEqual(await publish(), invalid);
  await writeFile(resultPath, result);
  const verifyPath = join(runDirectory, 'effects', 'verify.completed.json');
  const verify = await readFile(verifyPath, 'utf8');
  await writeFile(verifyPath, verify.replace(input.patchSha256, '0'.repeat(64)));
  assert.deepEqual(await publish(), invalid);
  await writeFile(verifyPath, verify);
  const manifestPath = join(runDirectory, 'manifest.json');
  const { digest: _oldDigest, ...manifest } = JSON.parse(await readFile(manifestPath, 'utf8'));
  const wrongProject = { ...manifest, workflow: '0'.repeat(64) };
  await writeFile(manifestPath, JSON.stringify({ ...wrongProject, digest: digestJson(wrongProject) }));
  assert.deepEqual(await publish(), invalid);
  await writeFile(manifestPath, JSON.stringify({ ...manifest, digest: digestJson(manifest) }));
  await writeFile(join(runDirectory, 'candidate.patch'), `${patch}tampered`);
  assert.deepEqual(await publish(), invalid);
  assert.deepEqual(staged.commands, []);
  assert.deepEqual(state.calls, []);
});

test('Publisher blocks unauthorized files, symlink modes and renames before GitHub access', async (t) => {
  const { publish, staged, state } = await fixture(t);
  const blocked = { status: 'blocked', reason: 'forbidden-change' };
  staged.path = 'package.json';
  assert.deepEqual(await publish(), blocked);
  staged.path = regression;
  staged.mode = '120000';
  assert.deepEqual(await publish(), blocked);
  staged.mode = '100644';
  staged.rawStatus = 'R100';
  assert.deepEqual(await publish(), blocked);
  assert.deepEqual(state.calls, []);
});

test('Publisher leaves the verified artifact intact if auth is unavailable or target moved', async (t) => {
  const { publish, runDirectory, state } = await fixture(t);
  state.auth = false;
  assert.deepEqual(await publish(), { status: 'unavailable', reason: 'github-unavailable' });
  state.auth = true;
  state.refs.set('main', oldSha);
  assert.deepEqual(await publish(), { status: 'blocked', reason: 'base-moved' });
  assert.deepEqual(state.calls, ['preflight', 'preflight']);
  assert.equal(await readFile(join(runDirectory, 'candidate.patch'), 'utf8'), patch);
  await assert.rejects(readFile(join(runDirectory, 'publication.intent.json')), { code: 'ENOENT' });
});

test('Publisher reconciles lost ref/PR responses and never reissues mutations after a durable receipt', async (t) => {
  const { publish, runDirectory, state } = await fixture(t);
  state.loseRefResponse = true;
  state.losePrResponse = true;
  state.pulls.push({ ...pull, number: 8, headRef: 'unrelated', url: `https://github.com/${githubRepository}/pull/8` });
  assert.deepEqual(await publish(), published);
  const saved = JSON.parse(await readFile(join(runDirectory, 'publication.receipt.json'), 'utf8'));
  assert.deepEqual(saved.receipt, published.receipt);
  state.refs.set('main', oldSha);
  assert.deepEqual(await publish(), published); // Receipt reconciliation performs no writes against the advanced base.
  assert.deepEqual(state.calls, ['preflight', 'upload', 'createRef', 'createPullRequest', 'preflight']);
  state.refs.set(branch, oldSha);
  assert.deepEqual(await publish(), { status: 'blocked', reason: 'remote-conflict' });
});

test('Publisher does not create twice if a PR submission is ambiguous and initially invisible', async (t) => {
  const { publish, state } = await fixture(t);
  state.losePrResponse = true;
  state.delayPr = true;
  const unknown = { status: 'unavailable', reason: 'publication-unconfirmed' };
  assert.deepEqual(await publish(), unknown);
  assert.deepEqual(await publish(), unknown);
  state.pulls.push(pull);
  assert.deepEqual(await publish(), published);
  assert.deepEqual(state.calls, ['preflight', 'upload', 'createRef', 'createPullRequest', 'preflight', 'preflight']);
});

test('Publisher blocks unowned refs and conflicting PRs in all states', async (t) => {
  const { publish, state } = await fixture(t);
  const blocked = { status: 'blocked', reason: 'remote-conflict' };
  state.refs.set(branch, sha);
  assert.deepEqual(await publish(), blocked);
  state.refs.delete(branch);
  for (const conflict of [{ state: 'closed' }, { headRepo: 'another/InternProof' }, { headSha: base },
    { baseRef: 'another-base' }, { number: 8, url: `https://github.com/${githubRepository}/pull/8` }]) {
    state.pulls = [{ ...pull, ...conflict }];
    assert.deepEqual(await publish(), blocked);
  }
  assert.ok(state.calls.every((call) => call === 'preflight'));
});

test('Publisher refuses to start a ref mutation after the deadline', async (t) => {
  const { publish, remote, state } = await fixture(t);
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const deadlineMs = 1100;
  assert.deepEqual(await publish(undefined, { deadlineMs: now }), { status: 'unavailable', reason: 'publication-deadline' });
  assert.deepEqual(state.calls, []);
  const originalUpload = remote.upload;
  remote.upload = async (candidate) => { await originalUpload(candidate); now = deadlineMs; };
  assert.deepEqual(await publish(undefined, { deadlineMs }), { status: 'unavailable', reason: 'publication-deadline' });
  assert.deepEqual(state.calls, ['preflight', 'upload']);
  assert.equal(state.refs.has(branch), false);
});

test('GitHub adapter uses fixed endpoints, all PR states, and only POST create for refs', async (t) => {
  const { input } = await fixture(t);
  let now = 1000;
  t.mock.method(Date, 'now', () => now);
  const deadlineMs = 1050;
  const calls: string[][] = [];
  const payloads: unknown[] = [];
  const remote = githubRemoteCommands('gh-double', input.shiftDirectory, async (file, args, options) => {
    assert.equal(file, 'gh-double');
    assert.deepEqual(options.env, { GH_PROMPT_DISABLED: '1' });
    assert.equal(options.timeout, 50);
    calls.push([...args]);
    if (args[0] === 'auth') return 'unused';
    assert.deepEqual(args.slice(0, 4), ['api', '--hostname', 'github.com', '--method']);
    if (args[4] === 'POST') {
      payloads.push(JSON.parse(await readFile(args[args.indexOf('--input') + 1], 'utf8')));
      return '{}';
    }
    if (args[5] === `repos/${githubRepository}`) return JSON.stringify({ full_name: githubRepository, can_push: true });
    if (args[5].includes('matching-refs')) return '[]';
    if (args[5].includes('state=all')) return '[]';
    throw new Error('Unexpected endpoint');
  }, { GH_PROMPT_DISABLED: '1' }, deadlineMs);
  await remote.preflight();
  assert.equal(await remote.ref(branch), undefined);
  assert.deepEqual(await remote.pullRequests(branch), []);
  await remote.createRef(branch, sha);
  await remote.createPullRequest(branch, 'main', 2, runId);
  assert.deepEqual(calls[0], ['auth', 'status', '--hostname', 'github.com', '--active']);
  assert.deepEqual(calls.filter((args) => args[4] === 'POST').map((args) => args[5]),
    [`repos/${githubRepository}/git/refs`, `repos/${githubRepository}/pulls`]);
  assert.deepEqual(payloads[0], { ref: `refs/heads/${branch}`, sha });
  assert.deepEqual(payloads[1], { head: branch, base: 'main',
    title: 'NightWatch candidate for issue #2', body: `Verified NightWatch run: ${runId}\n\nRelated to #2.`,
    draft: true, maintainer_can_modify: false });
  const before = calls.length;
  now = deadlineMs;
  await assert.rejects(remote.createRef(branch, sha));
  assert.equal(calls.length, before);
});

test('GitHub adapter requires exact blob, tree and commit hashes before a ref can be created', async (t) => {
  const { input } = await fixture(t);
  const posts: { endpoint: string; data: unknown }[] = [];
  let returnedCommitSha = sha;
  const remote = githubRemoteCommands('gh-double', input.shiftDirectory, async (_file, args) => {
    assert.equal(args[4], 'POST');
    const endpoint = args[5];
    const data = JSON.parse(await readFile(args[args.indexOf('--input') + 1], 'utf8'));
    posts.push({ endpoint, data });
    if (endpoint.endsWith('/blobs')) return JSON.stringify({ sha: analyzerSha });
    if (endpoint.endsWith('/trees')) return JSON.stringify({ sha: tree });
    if (endpoint.endsWith('/commits')) return JSON.stringify({ sha: returnedCommitSha });
    throw new Error('Unexpected remote mutation');
  }, {});
  const message = `NightWatch candidate for issue #2\n\nRun: ${runId}\n`;
  const content = Buffer.from('example\n').toString('base64');
  const candidate = { sha, base, baseTree, tree, message, blobs: [{ path: analyzer, sha: analyzerSha, content }] };
  await remote.upload(candidate);
  const identity = { name: 'InternProof NightWatch', email: 'nightwatch@internproof.invalid', date: '2000-01-01T00:00:00Z' };
  assert.deepEqual(posts, [
    { endpoint: `repos/${githubRepository}/git/blobs`, data: { content, encoding: 'base64' } },
    { endpoint: `repos/${githubRepository}/git/trees`, data: { base_tree: baseTree,
      tree: [{ path: analyzer, sha: analyzerSha, mode: '100644', type: 'blob' }] } },
    { endpoint: `repos/${githubRepository}/git/commits`, data: { message, tree, parents: [base], author: identity, committer: identity } },
  ]);
  returnedCommitSha = oldSha;
  await assert.rejects(remote.upload(candidate), RemoteObjectConflict);
});
