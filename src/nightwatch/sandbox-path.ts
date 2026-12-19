import { posix, win32 } from 'node:path';

/** Match Omega's lexical PATH rules without resolving anything against cwd. */
export function normalizeSandboxPath(value: string, platform = process.platform): string {
  const windows = platform === 'win32';
  const path = windows ? win32 : posix;
  const seen = new Set<string>();
  const entries: string[] = [];
  for (const entry of value.split(path.delimiter)) {
    if (!path.isAbsolute(entry) || entry.includes('\0')) continue;
    let canonical = path.normalize(entry);
    const { root } = path.parse(canonical);
    // On Windows a lone leading separator is still relative to the current drive.
    if (windows && root === '\\') continue;
    if (canonical !== root && canonical.endsWith(path.sep)) canonical = canonical.slice(0, -1);
    // A POSIX backslash can be literal, but Omega rejects a terminal one. Do not
    // remove it and accidentally admit a different directory.
    if (!windows && canonical.endsWith('\\')) continue;
    const key = windows ? canonical.toLowerCase() : canonical;
    if (seen.has(key)) continue;
    seen.add(key);
    entries.push(canonical);
  }
  return entries.join(path.delimiter);
}
