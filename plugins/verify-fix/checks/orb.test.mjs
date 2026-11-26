import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parseYaml, orbDir, routes, routeUrl, flow, topicsFor } from './orb.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REAL = process.env.ORB_KNOWLEDGE_DIR || orbDir({}, { repoRoot: HERE }).dir;
const real = (name, fn) => test(name, { skip: REAL && existsSync(join(REAL, 'ui/routes.yaml')) ? false : 'orb-knowledge dir absent (set ORB_KNOWLEDGE_DIR)' }, fn);

function fixture() {
  const d = mkdtempSync(join(tmpdir(), 'orb-'));
  mkdirSync(join(d, 'ui/flows'), { recursive: true });
  mkdirSync(join(d, 'catalog'), { recursive: true });
  mkdirSync(join(d, 'product/a/feat'), { recursive: true });
  mkdirSync(join(d, 'product/a/other'), { recursive: true });
  writeFileSync(join(d, 'ui/routes.yaml'), `# c
app: prophecy
routes:
  - name: home
    path: /metadata/
    params: []
    description: Home # trailing
  - name: proj
    path: /metadata/sql/{projectId}?entity=pipeline&name={pipelineName}
    params: [projectId, pipelineName]
`);
  writeFileSync(join(d, 'ui/flows/f1.yaml'), `name: f1
login: true
params:
  projectId: { description: Project id (number in the URL) }
steps:
  - goto: { route: proj }
  - waitFor:
      selector: '[data-test-id="a"], [data-test-id="b"]'
      state: visible
    note: >-
      folded line one
      line two
  - click: { selector: '.x:has([aria-label="{g}"]) >> text=Open' }
`);
  writeFileSync(join(d, 'catalog/aliases.generated.yaml'), `features:
  x.feat:
    topic: product/a/feat/README.md
    aliases:
      - zebra thing
      - quux
`);
  writeFileSync(join(d, 'product/a/feat/README.md'), `---
name: feat-alpha
description: >-
  Handles gizmo widgets and more.
metadata:
  id: x.feat
  last_verified: "prophecy@c3e14f6a5d51 2026-11-04"
---
# body gizmo gizmo
`);
  writeFileSync(join(d, 'product/a/other/README.md'), `---\nname: other\ndescription: nothing relevant\n---\n`);
  return d;
}

test('parseYaml: nested, lists, flow, block scalars, quotes', () => {
  const d = parseYaml(`a: 1\nb:\n  c: "x: y"\n  d: [1, two, 'three']\nl:\n  - p\n  - q: 1\n    r: {s: t, u: [1,2]}\ntxt: |\n  l1\n  l2\nz: ~\n`);
  assert.deepEqual(d, { a: 1, b: { c: 'x: y', d: [1, 'two', 'three'] }, l: ['p', { q: 1, r: { s: 't', u: [1, 2] } }], txt: 'l1\nl2', z: null });
});

test('fixture: routes, routeUrl, flow, topics', () => {
  const d = fixture();
  const r = routes(d);
  assert.equal(r.home.path, '/metadata/');
  assert.equal(r.home.description, 'Home');
  assert.deepEqual(r.proj.params, ['projectId', 'pipelineName']);
  assert.equal(routeUrl(d, 'proj', { projectId: 12, pipelineName: 'a/b' }, 'https://x.test/'), 'https://x.test/metadata/sql/12?entity=pipeline&name=a%2Fb');
  assert.throws(() => routeUrl(d, 'proj', { projectId: 1 }, 'https://x.test'), /missing param pipelineName/);
  assert.throws(() => routeUrl(d, 'nope', {}, ''), /unknown route/);
  const steps = flow(d, 'f1');
  assert.equal(steps.length, 3);
  assert.deepEqual(steps[0], { goto: { route: 'proj' } });
  assert.equal(steps[1].waitFor.selector, '[data-test-id="a"], [data-test-id="b"]');
  assert.equal(steps[1].note, 'folded line one line two');
  assert.equal(steps[2].click.selector, '.x:has([aria-label="{g}"]) >> text=Open');
  assert.throws(() => flow(d, '../x'), /unknown flow/);
  const t = topicsFor(d, ['gizmo']);
  assert.equal(t.length, 1);
  assert.equal(t[0].name, 'feat-alpha');
  assert.equal(t[0].last_verified, 'prophecy@c3e14f6a5d51 2026-11-04');
  assert.equal(t[0].score, 2);
  assert.equal(topicsFor(d, ['quux'])[0].score, 2);
  assert.equal(topicsFor(d, ['feat'])[0].score, 3);
  assert.deepEqual(topicsFor(d, ['absent-word']), []);
});

test('orbDir: env var, missing -> ok:false no throw', () => {
  const d = fixture();
  const ok = orbDir({ ORB_KNOWLEDGE_DIR: d }, { repoRoot: d });
  assert.equal(ok.ok, true); assert.equal(ok.dir, d);
  const lonely = mkdtempSync(join(tmpdir(), 'nogit-'));
  const bad = orbDir({ ORB_KNOWLEDGE_DIR: join(lonely, 'nope') }, { repoRoot: lonely });
  assert.equal(bad.ok, false);
  assert.match(bad.warning, /orb-knowledge not found/);
});

test('cli: missing orb -> ok:false exit 0; bad flag -> 2; fixture works', () => {
  const f = join(HERE, 'orb.mjs');
  const lonely = mkdtempSync(join(tmpdir(), 'nogit-'));
  const run = (args, env) => spawnSync('node', [f, ...args], { encoding: 'utf8', cwd: lonely, env: { PATH: process.env.PATH, ...env } });
  const m = run(['--routes'], { ORB_KNOWLEDGE_DIR: join(lonely, 'nope'), GIT_CEILING_DIRECTORIES: dirname(lonely) });
  assert.equal(m.status, 0);
  assert.equal(JSON.parse(m.stdout).ok, false);
  assert.equal(run(['--bogus'], {}).status, 2);
  const d = fixture();
  const r = run(['--route', 'proj', '--param', 'projectId=5', '--param', 'pipelineName=p', '--env', 'https://e.test'], { ORB_KNOWLEDGE_DIR: d });
  assert.equal(JSON.parse(r.stdout).result.url, 'https://e.test/metadata/sql/5?entity=pipeline&name=p');
  const t = run(['--topics', 'gizmo'], { ORB_KNOWLEDGE_DIR: d });
  assert.equal(JSON.parse(t.stdout).result[0].name, 'feat-alpha');
});

real('REAL routes.yaml: all routes parsed faithfully', () => {
  const r = routes(REAL);
  const names = Object.keys(r);
  const declared = (await_text()).match(/^\s+- name: /gm).length;
  assert.equal(names.length, declared);
  assert.equal(r.login.path, '/metadata/auth/signin');
  assert.deepEqual(r.project_tab.params, ['projectId', 'tab']);
  for (const [n, v] of Object.entries(r)) {
    assert.ok(typeof v.path === 'string' && v.path.startsWith('/'), n);
    const ph = [...v.path.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
    assert.deepEqual(ph.sort(), [...v.params].sort(), n);
  }
  assert.equal(routeUrl(REAL, 'sql_pipeline', { projectId: 7, pipelineName: 'p' }, 'https://h.test'), 'https://h.test/metadata/sql/7?entity=pipeline&name=p');
});
function await_text() { return readFileSync(join(REAL, 'ui/routes.yaml'), 'utf8'); }

real('REAL flows: login + open_sql_gem', () => {
  const login = flow(REAL, 'login');
  assert.deepEqual(login[0], { goto: { route: 'login' } });
  assert.equal(login[1].waitFor.selector, '[data-test-id="signin-email-input"]');
  assert.equal(login[1].waitFor.timeoutMs, 30000);
  assert.ok(login.at(-1).screenshot);
  const gem = flow(REAL, 'open_sql_gem');
  assert.equal(gem.length, 6);
  assert.match(gem[1].waitFor.selector, /aria-label="\{gemName\}"/);
  assert.match(gem[4].waitFor.selector, /sql-dialog-footer-default/);
  assert.match(gem[2].note, /^Hovering the tile body/);
});

real('REAL topicsFor: relevant + < 1.5s', () => {
  const t0 = Date.now();
  const t = topicsFor(REAL, ['ontology', 'cdm']);
  const ms = Date.now() - t0;
  assert.ok(ms < 1500, `took ${ms}ms`);
  assert.ok(t.length > 0 && t.length <= 5);
  assert.ok(t.some((x) => /ontology/.test(x.path)));
  assert.match(t[0].last_verified, /@[0-9a-f]{7,12} \d{4}-\d{2}-\d{2}/);
});
