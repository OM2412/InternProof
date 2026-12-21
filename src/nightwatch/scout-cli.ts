import { availableGh, createGitHubMonitor } from './github-monitor.ts';
import { validPullRequest } from './scout-api.ts';
import { runScout } from './scout.ts';
import type { ScoutOptions } from './scout.ts';

export function parseScoutArgs(args: readonly string[]): ScoutOptions | undefined {
  const options: ScoutOptions = {};
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (flag === '--offline' && !options.offline) options.offline = true;
    else if (flag === '--pr' && options.pr === undefined) {
      const value = args[++index];
      if (value === undefined || !/^[1-9]\d*$/u.test(value)) return;
      const number = Number(value);
      if (!validPullRequest(number) || String(number) !== value) return;
      options.pr = number;
    } else return;
  }
  return options;
}

async function main(args: string[]): Promise<number> {
  const options = parseScoutArgs(args);
  if (!options) {
    console.error('Usage: npm run nightwatch:scout -- [--offline] [--pr NUMBER]');
    return 2;
  }
  const github = options.offline ? undefined : createGitHubMonitor({ cwd: process.cwd(),
    command: await availableGh().catch(() => undefined) });
  const report = await runScout(options, { github });
  console.log(JSON.stringify(report));
  return report.status === 'complete' ? 0 : 1;
}

if (import.meta.main) {
  try { process.exitCode = await main(process.argv.slice(2)); }
  catch {
    console.error(JSON.stringify({ status: 'incomplete', error: 'workflow-failed' }));
    process.exitCode = 1;
  }
}
