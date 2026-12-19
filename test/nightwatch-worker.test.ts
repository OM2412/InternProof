import assert from 'node:assert/strict';
import { mkdtemp, readdir, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname } from 'node:path';
import { test } from 'node:test';
import { normalizeSandboxPath } from '../src/nightwatch/sandbox-path.ts';
import { WorkerFailure } from '../src/nightwatch/worker-failure.ts';
import { runWorkerPreflight, workerLaunchOptions, workerSandboxEnv } from '../src/nightwatch/worker.ts';

const powerShell = 'C:\\WINDOWS\\System32\\WindowsPowerShell\\v1.0';

test('Windows sandbox PATH removes the exact failing PowerShell suffix and deduplicates paths with spaces', () => {
  const input = [powerShell + '\\', 'C:/Program Files/Git/cmd//', 'c:\\program files\\Git\\cmd', 'D:/tools/bin/../'];
  assert.equal(normalizeSandboxPath(input.join(';'), 'win32'), `${powerShell};C:\\Program Files\\Git\\cmd;D:\\tools`);
});

test('Windows accepts drive and UNC roots but drops empty, drive-relative and current-drive entries', () => {
  const input = ['', 'tools', '..\\tools', '.\\bin', 'C:bin', 'C:', '\\Windows', '/Windows', 'C:/', 'c:\\\\',
    'D:\\', '\\\\server\\share\\', '//server/share/', ''];
  assert.equal(normalizeSandboxPath(input.join(';'), 'win32'), 'C:\\;D:\\;\\\\server\\share\\');
  assert.equal(normalizeSandboxPath(';;relative;C:bin;\\current-drive;', 'win32'), '');
});

test('Linux and macOS use POSIX separators, preserve the root and deduplicate case-sensitively', () => {
  const input = ':/usr//local/bin/:relative:/opt/Toolkit With Spaces/./bin/:/usr/local/bin:/:/opt/Bin:/opt/bin:/literal\\:';
  const expected = '/usr/local/bin:/opt/Toolkit With Spaces/bin:/:/opt/Bin:/opt/bin';
  for (const platform of ['linux', 'darwin'] as const) assert.equal(normalizeSandboxPath(input, platform), expected);
});

test('the sandbox gets a new minimal environment and never falls back to the original PATH', () => {
  const source = { Path: powerShell + '\\;relative', HOME: 'fake-home', API_KEY: 'fake-secret' };
  assert.deepEqual(workerSandboxEnv(source, 'win32'), { PATH: powerShell, HOME: 'fake-home' });
  assert.equal(source.Path, powerShell + '\\;relative');
  assert.deepEqual(workerSandboxEnv({ Path: 'relative' }, 'win32'), { PATH: '' });
});

test('both launch modes use the same allowlisted sandbox; only repair has a prompt', () => {
  const repair = workerLaunchOptions('tirion.exe', '.', { operation: 'repair', workflowRunId: 'fake-run' });
  const version = workerLaunchOptions('tirion.exe', '.', { operation: 'version' });
  assert.deepEqual(version.sandbox, repair.sandbox);
  assert.deepEqual(version.sandbox.commandAllowlist, ['tirion.exe']);
  assert.equal(version.sandbox.inheritEnv, false);
  assert.equal(version.sandbox.env.PATH, normalizeSandboxPath(version.sandbox.env.PATH));
  assert.deepEqual(version.profile.args, ['--version']);
  assert.deepEqual(version.profile.allowedTools, []);
  assert.equal(version.timeoutMs, 15_000);
  assert.equal(repair.timeoutMs, 450_000);
  assert.ok(repair.profile.args?.includes('workspace'));
  assert.ok(repair.profile.args?.includes('fail-on-ask'));
  assert.ok(repair.profile.args?.includes('required'));
});

test('version-only preflight uses a temporary cwd and cleans it up even on refusal', async (t) => {
  const scratch = await realpath(await mkdtemp((process.env.NIGHTWATCH_TEST_SCRATCH ?? tmpdir()) + '/nightwatch-test-'));
  t.after(() => rm(scratch, { recursive: true, force: true }));
  for (const outcome of ['success', 'failure', 'unexpected'] as const) {
    let calls = 0;
    const preflight = runWorkerPreflight('fake-tirion.exe', scratch, async (command, cwd, invocation) => {
      calls++;
      assert.equal(command, 'fake-tirion.exe');
      assert.equal(dirname(cwd), scratch);
      assert.deepEqual(invocation, { operation: 'version' });
      assert.deepEqual(await readdir(cwd), []);
      if (outcome === 'failure') throw new WorkerFailure('failed', 1, 'spawn EPERM');
      return { id: 'fake-session', stdout: outcome === 'success' ? 'tirion 0.5.0.983+a793bae22837\r\n' : 'secret-sentinel' };
    });
    if (outcome === 'success') {
      assert.deepEqual(await preflight, { mode: 'worker-preflight', status: 'succeeded', version: '0.5.0.983+a793bae22837' });
    } else await assert.rejects(preflight, { code: 'worker-failed' });
    assert.equal(calls, 1);
    assert.deepEqual(await readdir(scratch), []);
  }
});

test('worker failure categories are fixed and exclude diagnostic text', () => {
  const cases = [
    [new WorkerFailure('failed', 1, 'Sandbox command is not in commandAllowlist: private-path'), 'sandbox-allowlist'],
    [new WorkerFailure('failed', 1, 'spawn private-path EPERM'), 'spawn-denied'],
    [new WorkerFailure('failed', 75, 'private-path'), 'nonzero-exit'],
    [new WorkerFailure('failed', undefined, 'private-path'), 'supervisor-error'],
    [new WorkerFailure('timed_out', 1, 'private-path'), 'timed-out'],
    [new WorkerFailure('cancelled', 130, 'private-path'), 'cancelled'],
  ] as const;
  for (const [failure, expected] of cases) {
    assert.equal(failure.details.category, expected);
    assert.doesNotMatch(JSON.stringify(failure), /private-path/u);
  }
});
