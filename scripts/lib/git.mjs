import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const KNOWN_GIT_PATHS = ['/usr/bin/git', '/opt/homebrew/bin/git', '/usr/local/bin/git'];

function resolveGitBinary() {
  for (const candidate of KNOWN_GIT_PATHS) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return '/usr/bin/git';
}

export function runGit(args, options = {}) {
  const gitBin = resolveGitBinary();
  return execFileSync(gitBin, args, options);
}
