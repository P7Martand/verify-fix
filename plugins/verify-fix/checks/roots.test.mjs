import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync, execFileSync } from 'node:child_process';
import { resolveRoots } from './roots.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const tmp = () => realpathSync(mkdtempSync(join(tmpdir(), 'roots-')));

test('repoRoot cache + qa_automation; missing listed', () => {
  const r = tmp();
  mkdirSync(join(r, '.frontend-cache', 'prophecy-frontend'), { recursive: true });
  mkdirSync(join(r, '.frontend-cache', 'prophecy'), { recursive: true });
  const out = resolveRoots({ repoRoot: r, env: {} });
  assert.equal(out.roots.qa_automation, r);
  assert.equal(out.roots['prophecy-frontend'], join(r, '.frontend-cache', 'prophecy-frontend'));
  assert.deepEqual(out.missing.sort(), ['orb-knowledge', 'prophecy-knowledge-graph', 'prophecy-orchestrate']);
  assert.equal(out.roots['orb-knowledge'], undefined);
});

test('worktree resolves cache via main checkout (git common dir)', () => {
  const main = tmp();
  execFileSync('git', ['init', '-q', main]);
  execFileSync('git', ['-C', main, '-c', 'user.email=a@b', '-c', 'user.name=x', 'commit', '-q', '--allow-empty', '-m', 'i']);
  mkdirSync(join(main, '.frontend-cache', 'prophecy-orchestrate'), { recursive: true });
  const wt = join(tmp(), 'wt');
  execFileSync('git', ['-C', main, 'worktree', 'add', '-q', wt]);
  const out = resolveRoots({ repoRoot: wt, env: {} });
  assert.equal(out.roots['prophecy-orchestrate'], join(main, '.frontend-cache', 'prophecy-orchestrate'));
  assert.equal(out.roots.qa_automation, wt);
});

test('orb-knowledge via ORB_KNOWLEDGE_DIR; CLI prints JSON', () => {
  const r = tmp(), orb = tmp();
  mkdirSync(join(orb, 'ui'));
  execFileSync('node', ['-e', `require('fs').writeFileSync(${JSON.stringify(join(orb, 'ui', 'routes.yaml'))}, 'routes: []\\n')`]);
  const out = resolveRoots({ repoRoot: r, env: { ORB_KNOWLEDGE_DIR: orb } });
  assert.equal(out.roots['orb-knowledge'], orb);
  const p = spawnSync('node', [join(here, 'roots.mjs'), '--repo-root', r], { encoding: 'utf8', env: { ...process.env, ORB_KNOWLEDGE_DIR: orb } });
  assert.equal(p.status, 0);
  assert.equal(JSON.parse(p.stdout).roots['orb-knowledge'], orb);
  assert.equal(spawnSync('node', [join(here, 'roots.mjs'), '--zzz']).status, 2);
});
