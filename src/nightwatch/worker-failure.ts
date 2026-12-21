import { NightwatchError } from './safety.ts';

type WorkerFailureStatus = 'failed' | 'timed_out' | 'cancelled';
export interface WorkerFailureDetails {
  readonly status: WorkerFailureStatus;
  readonly exitCode?: number;
  readonly category: 'sandbox-path' | 'sandbox-allowlist' | 'spawn-denied' | 'timed-out' |
    'cancelled' | 'nonzero-exit' | 'supervisor-error';
}

function category(status: WorkerFailureStatus, exitCode?: number, diagnostic?: string): WorkerFailureDetails['category'] {
  if (status === 'timed_out') return 'timed-out';
  if (status === 'cancelled') return 'cancelled';
  if (diagnostic?.startsWith('Sandbox command is not in commandAllowlist:')) {
    return diagnostic.includes("the policy's env.PATH names ") ? 'sandbox-path' : 'sandbox-allowlist';
  }
  if (diagnostic && /^spawn\b[^\r\n]*\b(?:EPERM|EACCES)\b/u.test(diagnostic)) return 'spawn-denied';
  return exitCode !== undefined && exitCode !== 0 ? 'nonzero-exit' : 'supervisor-error';
}

export class WorkerFailure extends NightwatchError {
  readonly details: WorkerFailureDetails;
  constructor(status: WorkerFailureStatus, exitCode?: number, diagnostic?: string) {
    super(status === 'failed' ? 'worker-failed' : 'worker-interrupted');
    const numericExit = Number.isSafeInteger(exitCode) ? exitCode : undefined;
    this.details = Object.freeze({ status, exitCode: numericExit, category: category(status, numericExit, diagnostic) });
  }
}
