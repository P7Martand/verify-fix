// roots.mjs - resolve the citation roots {alias: dir}. resolveRoots({repoRoot, env}) -> {roots, missing[]}
import { existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { orbDir } from './orb.mjs';

export const CACHE_ALIASES = ['prophecy-frontend', 'prophecy', 'prophecy-orchestrate', 'prophecy-knowledge-graph'];
const isDir = (d) => { try { return statSync(d).isDirectory(); } catch { return false; } };

// main checkout root = dir holding the git common dir (works from a worktree)
function mainRoot(repoRoot) {
  try {
    const common = execFileSync('git', ['-C', repoRoot, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    return dirname(resolve(repoRoot, common));
  } catch { return null; }
}

export function resolveRoots({ repoRoot = process.cwd(), env = process.env } = {}) {
  const repo = resolve(repoRoot);
  const main = mainRoot(repo);
  const roots = { qa_automation: repo };
  const missing = [];
  for (const a of CACHE_ALIASES) {
    const cands = [join(repo, '.frontend-cache', a), ...(main ? [join(main, '.frontend-cache', a)] : [])];
    const hit = cands.find(isDir);
    if (hit) roots[a] = hit; else missing.push(a);
  }
  const orb = orbDir(env, { repoRoot: repo });
  if (orb.ok && orb.dir && existsSync(orb.dir)) roots['orb-knowledge'] = orb.dir; else missing.push('orb-knowledge');
  return { roots, missing };
}

const USAGE = 'usage: node roots.mjs [--repo-root <dir>]\n';
export function cli(argv, env = process.env) {
  let repoRoot = process.cwd();
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--repo-root' && i + 1 < argv.length) repoRoot = argv[++i];
    else { process.stderr.write(USAGE); return 2; }
  }
  process.stdout.write(JSON.stringify(resolveRoots({ repoRoot, env })) + '\n');
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(cli(process.argv.slice(2)));
