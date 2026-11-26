import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync, execFileSync } from 'node:child_process';
import { classify, mentionsTestPlan, subtasksWithPRs, priorityOf, pickVersion } from './classify.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const fx = (n) => join(here, 'fixtures', 'classify', n);
const load = (n) => JSON.parse(readFileSync(fx(n), 'utf8'));
const run = (...a) => spawnSync('node', [join(here, 'classify.mjs'), ...a], { encoding: 'utf8' });
const task = (o = {}) => ({ data: { gid: '1', name: 't', notes: '', custom_fields: [], projects: [], subtasks: [], comments: [], ...o } });
const TEMPLATE = 'Test plan\n (MANDATORY if asana has tag feature/hotfix/qa)\n\nA) Please describe the dev tests that you ran to verify your changes (or the doc link)\n- go test\n\nB) Please describe the tests that you expect the QA team to run to verify your changes (or the doc link)\n- read parquet\n';

test('fixture: this ticket (template test-plan section, cherry-pick) -> ticket, P1, 4.2.14.0', () => {
  const r = classify(load('ticket-1220859216990541.json'));
  assert.equal(r.mode, 'ticket');
  assert.equal(r.priority, 'P1');
  assert.equal(r.version, '4.2.14.0');
  assert.match(r.version_basis, /lowest cherry-pick tag/);
  assert.deepEqual([r.inputs.mentionsTestPlan, r.inputs.subtasksWithPRs, r.inputs.typeField], [false, 0, 'Task']);
  assert.match(r.basis, /ticket/);
});
test('fixture: feature with subtasks + PRs -> feature', () => {
  const r = classify(load('feature-subtasks-prs.json'));
  assert.equal(r.mode, 'feature');
  assert.equal(r.inputs.subtasksWithPRs, 2);
  assert.equal(r.priority, 'P2');
  assert.deepEqual([r.version, r.version_basis], ['4.2.15.0', 'QA Release Tag field']);
});
test('fixture: ticket linking a test-plan sheet -> feature; Prophecy Version never the fix version', () => {
  const r = classify(load('feature-linked-sheet.json'));
  assert.equal(r.mode, 'feature');
  assert.equal(r.inputs.mentionsTestPlan, true);
  assert.equal(r.priority, 'unknown');
  assert.deepEqual([r.version, r.version_basis], ['4.2.15.0', 'merge tag']);
});

test('mentionsTestPlan: the standard PR-template headings never count', () => {
  assert.equal(mentionsTestPlan(task({ notes: TEMPLATE })), false);
  assert.equal(mentionsTestPlan(task({ notes: 'Test plan\nsee below' })), false);
});
test('mentionsTestPlan: a sheet/xlsx link counts anywhere', () => {
  assert.equal(mentionsTestPlan(task({ notes: 'cases: https://x.sharepoint.com/s/qa/plan.xlsx?web=1' })), true);
  assert.equal(mentionsTestPlan(task({ comments: [{ text: 'https://docs.google.com/spreadsheets/d/abc/edit' }] })), true);
  assert.equal(mentionsTestPlan(task({ attachments: [{ name: 'Feature_testplan.xlsx' }] })), true);
});
test('mentionsTestPlan: a document link counts only on a test-plan line or under heading B', () => {
  assert.equal(mentionsTestPlan(task({ notes: 'design: https://docs.google.com/document/d/abc/edit' })), false);
  assert.equal(mentionsTestPlan(task({ notes: 'QA test plan: https://docs.google.com/document/d/abc/edit' })), true);
  assert.equal(mentionsTestPlan(task({ notes: `${TEMPLATE}https://docs.google.com/document/d/abc/edit\n` })), true);
  assert.equal(mentionsTestPlan(task({ notes: `${TEMPLATE}\nDocumentation Links\nhttps://docs.google.com/document/d/abc/edit\n` })), false);
});
test('mentionsTestPlan: a comment or subtask asking QA for a test plan counts', () => {
  assert.equal(mentionsTestPlan(task({ comments: [{ text: 'QA please write a test plan for this' }] })), true);
  assert.equal(mentionsTestPlan(task({ comments: [{ text: 'test plan needed before release' }] })), true);
  assert.equal(mentionsTestPlan(task({ subtasks: [{ name: 'QA: test plan' }] })), true);
  assert.equal(mentionsTestPlan(task({ comments: [{ text: 'Very minimal just a basic s3 connector test' }] })), false);
});
test('subtasksWithPRs counts subtasks with a PR link (name, notes or comments)', () => {
  const pr = 'https://github.com/SimpleDataLabsInc/prophecy/pull/1';
  assert.equal(subtasksWithPRs(task({ subtasks: [{ name: pr }, { notes: `x ${pr}` }, { comments: [{ text: pr }] }, { notes: 'none' }] })), 3);
  assert.equal(subtasksWithPRs(task({ notes: pr })), 0);
});
test('priority from the Priority custom field only', () => {
  assert.equal(priorityOf(task({ custom_fields: [{ name: 'Priority*', display_value: 'P0 (24 hours)' }] })), 'P0');
  assert.equal(priorityOf(task({ name: 'P0 outage', custom_fields: [] })), 'unknown');
  assert.equal(priorityOf(task({ custom_fields: [{ name: 'Priority*', display_value: null }] })), 'unknown');
});

const merged = (tag) => ({ text: `PR merged by dev-user (Dev User) against branch main: https://github.com/SimpleDataLabsInc/x/pull/1 | Tag: ${tag}` });
const picked = (tag, br) => ({ text: `Changes abc by user dev-user cherry-picked to branch releases/v${br} | Tag: ${tag} | Repo: x` });
test('version: cherry-pick on the env release wins; else lowest cherry-pick; else merge; else QA Release Tag; else null', () => {
  const comments = [merged('4.2.15.0'), picked('4.2.14.0', '4.2.14'), picked('4.2.13.8', '4.2.13')];
  assert.equal(pickVersion(task({ comments }), '4.2.14.3').version, '4.2.14.0');
  assert.match(pickVersion(task({ comments }), 'releases/v4.2.14').version_basis, /env release releases\/v4\.2\.14/);
  assert.equal(pickVersion(task({ comments }), '4.2.15.1').version, '4.2.15.0');
  assert.equal(pickVersion(task({ comments })).version, '4.2.13.8');
  assert.match(pickVersion(task({ comments }), '4.2.12.0').version_basis, /not on env release releases\/v4\.2\.12/);
  assert.equal(pickVersion(task({ comments: [merged('4.2.15.0')] })).version, '4.2.15.0');
  const qa = [{ name: 'QA Release Tag', display_value: '4.2.15.0, 4.2.14.0' }, { name: 'Prophecy Version ', display_value: '4.2.13.6' }];
  assert.deepEqual(pickVersion(task({ custom_fields: qa })), { version: '4.2.14.0', version_basis: 'QA Release Tag field' });
  assert.equal(pickVersion(task({ custom_fields: [{ name: 'Prophecy Version ', display_value: '4.2.13.6' }] })).version, null);
});
test('override and QA Bugs project go through classifyTicket', () => {
  assert.equal(classify(task(), { override: 'feature' }).mode, 'feature');
  assert.equal(classify(task({ projects: [{ gid: '1201755380090772' }], subtasks: [{ notes: 'https://github.com/SimpleDataLabsInc/x/pull/9' }] })).mode, 'ticket');
});

test('CLI: --task prints {mode, priority, basis, version, version_basis}; bad args exit 2', () => {
  const p = run('--task', fx('ticket-1220859216990541.json'));
  assert.equal(p.status, 0, p.stderr);
  const o = JSON.parse(p.stdout);
  assert.deepEqual([o.mode, o.priority, o.version], ['ticket', 'P1', '4.2.14.0']);
  assert.ok(typeof o.basis === 'string' && typeof o.version_basis === 'string');
  assert.equal(JSON.parse(run('--task', fx('ticket-1220859216990541.json'), '--release', '4.2.15.0').stdout).version, '4.2.15.0');
  assert.equal(run().status, 2);
  assert.equal(run('--task', fx('ticket-1220859216990541.json'), '--override', 'nope').status, 2);
  assert.equal(run('--task', '/nonexistent.json').status, 2);
});

// N5: both the raw Asana response and the bare task object
test('N5: --task accepts {data:{…}} and the bare task object', () => {
  const raw = load('ticket-1220859216990541.json');
  const bare = raw.data;
  const dir = mkdtempSync(join(tmpdir(), 'classify-n5-'));
  const f = join(dir, 'bare.json');
  writeFileSync(f, JSON.stringify(bare));
  const a = JSON.parse(run('--task', fx('ticket-1220859216990541.json')).stdout);
  const b = JSON.parse(run('--task', f).stdout);
  assert.deepEqual(b, a);
  assert.deepEqual(classify(bare), classify(raw));
  assert.equal(b.version, '4.2.14.0');
});

// N1: fix commit of the target env's release branch, never the main SHA
function gitRepo(root, alias) {
  const d = join(root, '.frontend-cache', alias);
  mkdirSync(d, { recursive: true });
  const g = (...a) => execFileSync('git', ['-C', d, '-c', 'user.name=t', '-c', 'user.email=t@example.test', ...a], { encoding: 'utf8' }).trim();
  g('init', '-q', '-b', 'main');
  writeFileSync(join(d, 'a.txt'), '1');
  g('add', '.'); g('commit', '-q', '-m', 'base');
  g('checkout', '-q', '-b', 'releases/v4.2.14');
  g('checkout', '-q', 'main');
  writeFileSync(join(d, 'a.txt'), '2');
  g('commit', '-q', '-am', 'fix region check (#2989)');
  const mainSha = g('rev-parse', 'HEAD');
  g('checkout', '-q', 'releases/v4.2.14');
  writeFileSync(join(d, 'b.txt'), '3');
  g('add', '.'); g('commit', '-q', '-m', 'fix region check (#2989)');
  const relSha = g('rev-parse', 'HEAD');
  g('checkout', '-q', 'main');
  return { mainSha, relSha };
}
test('N1: fix_commits = merge commit on main + cherry-pick commit on the release branch (different SHAs)', () => {
  const root = mkdtempSync(join(tmpdir(), 'classify-n1-'));
  const { mainSha, relSha } = gitRepo(root, 'prophecy-orchestrate');
  assert.notEqual(mainSha, relSha);
  const r = classify(load('ticket-1220859216990541.json'), { repoRoot: root });
  const by = Object.fromEntries(r.fix_commits.map((c) => [c.branch, c]));
  assert.deepEqual(by.main, { repo: 'prophecy-orchestrate', branch: 'main', sha: mainSha, subject: 'fix region check (#2989)' });
  assert.deepEqual(by['releases/v4.2.14'], { repo: 'prophecy-orchestrate', branch: 'releases/v4.2.14', sha: relSha, subject: 'fix region check (#2989)' });
  assert.equal(r.fix_commits.length, 2);
});
test('N1: missing cache or branch -> sha:null; CLI prints fix_commits', () => {
  const empty = mkdtempSync(join(tmpdir(), 'classify-n1-empty-'));
  const r = classify(load('ticket-1220859216990541.json'), { repoRoot: empty });
  assert.equal(r.fix_commits.length, 2);
  for (const c of r.fix_commits) assert.deepEqual([c.sha, c.subject], [null, null]);
  const root = mkdtempSync(join(tmpdir(), 'classify-n1-cli-'));
  gitRepo(root, 'prophecy-orchestrate');
  const p = run('--task', fx('ticket-1220859216990541.json'), '--repo-root', root);
  assert.equal(p.status, 0, p.stderr);
  assert.ok(JSON.parse(p.stdout).fix_commits.every((c) => /^[0-9a-f]{40}$/.test(c.sha)));
});
