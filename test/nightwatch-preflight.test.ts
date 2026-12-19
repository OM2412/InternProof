import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { NightwatchError } from '../src/nightwatch/safety.ts';
import { runTriagePreflight } from '../src/nightwatch/triage.ts';

const root = () => mkdtemp(join(process.env.NIGHTWATCH_TEST_SCRATCH ?? tmpdir(), 'nightwatch-preflight-test-'));

test('triage preflight only calls Omega with the Google route and cleans up its scratch directory', async (t) => {
  const scratch = await root();
  t.after(() => rm(scratch, { recursive: true, force: true }));
  let calls = 0;
  for (const decision of ['repair', 'decline'] as const) {
    const result = await runTriagePreflight(async (file, args, { cwd }) => {
      calls++;
      assert.equal(file, process.execPath);
      assert.deepEqual(args.slice(0, 3), ['fake-omega.cjs', 'run', '--spec']);
      assert.deepEqual(args.slice(6, 10), ['--backend', 'google', '--model', 'gemini-2.5-flash']);
      assert.equal(dirname(cwd), scratch);
      assert.deepEqual(await readdir(cwd), ['triage.agent.json']);
      return JSON.stringify({ decision });
    }, 'fake-omega.cjs', scratch);
    assert.deepEqual(result, { mode: 'live-triage-preflight', issue: 2, backend: 'google', model: 'gemini-2.5-flash', decision });
    assert.deepEqual(await readdir(scratch), []);
  }
  assert.equal(calls, 2);
});

test('triage preflight fails closed on an Omega error or echo output with no fallback', async (t) => {
  const scratch = await root();
  t.after(() => rm(scratch, { recursive: true, force: true }));
  for (const fail of [true, false]) {
    let calls = 0;
    await assert.rejects(runTriagePreflight(async () => {
      calls++;
      if (fail) throw new NightwatchError('triage-failed');
      return 'Echo: {"decision":"repair"}';
    }, 'fake-omega.cjs', scratch), { code: fail ? 'triage-failed' : 'malformed-triage' });
    assert.equal(calls, 1);
    assert.deepEqual(await readdir(scratch), []);
  }
});
