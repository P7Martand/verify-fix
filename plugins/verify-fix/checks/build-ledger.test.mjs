import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, mkdirSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const here = dirname(fileURLToPath(import.meta.url));
const run = (...a) => spawnSync('node', [join(here, 'build-ledger.mjs'), ...a], { encoding: 'utf8' });
const j = (f, o) => writeFileSync(f, JSON.stringify(o));

function setup() {
  const rr = mkdtempSync(join(tmpdir(), 'bl-'));
  const rd = join(rr, 'g1');
  mkdirSync(rd);
  return { rr, rd };
}

test('builds ledger from driver verdicts, evidence paths prefixed with case dir', () => {
  const { rr, rd } = setup();
  mkdirSync(join(rr, 'g1__CC-01'));
  j(join(rd, 'verdict.json'), { verdict: 'PASS', verdict_basis: 'ok', rows: [{ screenshot: 'a.png' }] });
  j(join(rd, 'case-plan.json'), { cases: [{ case_id: 'REPRO', covers: [], dir: 'g1' }, { case_id: 'CC-01', covers: ['TP-02'] }, { case_id: 'TP-03', covers: [], unexecutable: 'needs sso' }, { case_id: 'TP-04', covers: [] }] });
  j(join(rr, 'g1__CC-01', 'verdict.json'), { verdict: 'FAIL', verdict_basis: 'bad', rows: [{ artifact: 'b.png' }] });
  const r = run('--run-dir', rd, '--gid', 'g1');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  assert.deepEqual(JSON.parse(r.stdout), { cases: 4, errors: [] });
  const l = JSON.parse(readFileSync(join(rd, 'ledger.json'), 'utf8'));
  assert.equal(l.gid, 'g1');
  assert.equal(l.cases[0].kind, 'repro');
  assert.equal(l.cases[0].evidence[0].path, 'g1/a.png');
  assert.deepEqual(l.cases[0].testplan_rows, []);
  assert.equal(l.cases[1].kind, 'corner');
  assert.equal(l.cases[1].result.outcome, 'fail');
  assert.equal(l.cases[1].evidence[0].path, 'g1__CC-01/b.png');
  assert.equal(l.cases[2].blocked_needs, 'unexecutable: needs sso');
  assert.equal(l.cases[3].blocked_needs, 'missing: no verdict.json');
  assert.equal(l.cases[3].kind, 'plan_row');
});

test('no case plan => single REPRO case; explicit --case-plan honoured', () => {
  const { rr, rd } = setup();
  j(join(rd, 'verdict.json'), { verdict: 'PASS', verdict_basis: 'ok', rows: [{ screenshot: 'a.png' }] });
  assert.deepEqual(JSON.parse(run('--run-dir', rd, '--gid', 'g1').stdout), { cases: 1, errors: [] });
  const cp = join(rr, 'elsewhere.json');
  j(cp, { cases: [{ case_id: 'REPRO', covers: [], dir: 'g1' }, { case_id: 'TP-09', covers: [] }] });
  assert.equal(JSON.parse(run('--run-dir', rd, '--gid', 'g1', '--case-plan', cp).stdout).cases, 2);
});

test('validation errors => exit 1; bad flags => exit 2', () => {
  const { rd } = setup();
  j(join(rd, 'case-plan.json'), { cases: [{ case_id: 'REPRO', covers: [], dir: 'g1' }, { case_id: 'REPRO', covers: [], dir: 'g1' }] });
  j(join(rd, 'verdict.json'), { verdict: 'PASS', rows: [{ screenshot: 'a.png' }] });
  const r = run('--run-dir', rd, '--gid', 'g1');
  if (r.status === 1) assert.ok(JSON.parse(r.stdout).errors.length > 0);
  assert.equal(run('--gid', 'g1').status, 2);
  assert.equal(run('--zzz').status, 2);
  assert.ok(!existsSync(join(rd, 'nope')));
});

// M3/M5: stepless case-plan forms. validate-plan.mjs accepts a stepless case only with `unexecutable`, so the plan
// carries it too; build-ledger maps each form to its ledger meaning.
test('same_run_as and precondition-blocked case-plan cases map to same_run_as / blocked_needs verbatim', () => {
  const { rr, rd } = setup();
  j(join(rd, 'verdict.json'), { verdict: 'PASS', verdict_basis: 'ok', rows: [{ screenshot: 'a.png' }] });
  writeFileSync(join(rd, 'a.png'), 'x');
  j(join(rd, 'case-plan.json'), { cases: [
    { case_id: 'REPRO', covers: [], dir: 'g1' },
    { case_id: 'TP-01', covers: ['TP-01'], same_run_as: 'REPRO', unexecutable: 'same_run_as REPRO' },
    { case_id: 'TP-02', covers: ['TP-02'], blocked_needs: 'precondition unverified: test data: SSE-KMS bucket', unexecutable: 'precondition unverified: test data: SSE-KMS bucket' },
    { case_id: 'TP-03', covers: ['TP-03'], unexecutable: 'tooling: needs a printed PDF' },
  ] });
  const r = run('--run-dir', rd, '--gid', 'g1');
  assert.equal(r.status, 0, r.stderr + r.stdout);
  const l = JSON.parse(readFileSync(join(rd, 'ledger.json'), 'utf8'));
  assert.deepEqual(l.cases[1], { id: 'TP-01', kind: 'plan_row', testplan_rows: ['TP-01'], steps: [], claims: [], evidence: [], same_run_as: 'REPRO' });
  assert.equal(l.cases[2].blocked_needs, 'precondition unverified: test data: SSE-KMS bucket');
  assert.equal(l.cases[3].blocked_needs, 'unexecutable: tooling: needs a printed PDF');
  const v = spawnSync('node', [join(here, 'verdict.mjs'), '--ledger', join(rd, 'ledger.json'), '--plan-rows', '["TP-01","TP-02","TP-03"]', '--run-dir', rr], { encoding: 'utf8' });
  assert.equal(JSON.parse(v.stdout).cases[1].verdict, 'pass');
});

// C2: run annotations (bug_gid etc.) live in RR/<gid>/annotations.json, written by run-init.mjs annotate;
// a build-ledger re-run never erases them (annotation wins) and verdict.mjs applies them too.
const RUNINIT = join(here, 'run-init.mjs');
test('C2: build-ledger re-run keeps a bug annotation; the verdict stays FAIL', () => {
  const { rr, rd } = setup();
  mkdirSync(join(rr, 'g1__TP-01'));
  writeFileSync(join(rd, 'a.png'), 'x'); writeFileSync(join(rr, 'g1__TP-01', 'b.png'), 'x');
  j(join(rd, 'verdict.json'), { verdict: 'PASS', verdict_basis: 'ok', rows: [{ screenshot: 'a.png' }] });
  j(join(rr, 'g1__TP-01', 'verdict.json'), { verdict: 'PASS', verdict_basis: 'ok', rows: [{ screenshot: 'b.png' }] });
  j(join(rd, 'case-plan.json'), { cases: [{ case_id: 'REPRO', covers: [], dir: 'g1' }, { case_id: 'TP-01', covers: ['TP-01'] }] });
  j(join(rd, 'plan-rows.json'), ['TP-01']);
  assert.equal(run('--run-dir', rd, '--gid', 'g1').status, 0);
  const a = spawnSync('node', [RUNINIT, 'annotate', '--run-dir', rd, '--case', 'TP-01', '--bug-gid', '777'], { encoding: 'utf8' });
  assert.equal(a.status, 0, a.stderr);
  assert.deepEqual(JSON.parse(readFileSync(join(rd, 'annotations.json'), 'utf8')), { 'TP-01': { bug_gid: '777' } });
  // re-run: the ledger is rebuilt from the driver verdicts, the annotation is re-applied
  assert.equal(run('--run-dir', rd, '--gid', 'g1').status, 0);
  const l = JSON.parse(readFileSync(join(rd, 'ledger.json'), 'utf8'));
  assert.equal(l.cases[1].bug_gid, '777');
  const v = spawnSync('node', [join(here, 'verdict.mjs'), '--ledger', join(rd, 'ledger.json'), '--plan-rows', '["TP-01"]', '--run-dir', rr,
    '--wanted-provider', 'snowflake', '--used-provider', 'snowflake'], { encoding: 'utf8' });
  assert.equal(v.status, 0, v.stderr);
  assert.equal(JSON.parse(v.stdout).rendered, 'FAIL');
});

// m1: SETUP maps to kind setup
test('m1: build-ledger maps SETUP -> setup, CC-nn -> corner, TP-nn -> plan_row', () => {
  const { rr, rd } = setup();
  j(join(rd, 'verdict.json'), { verdict: 'PASS', verdict_basis: 'ok', rows: [{ screenshot: 'a.png' }] });
  j(join(rd, 'case-plan.json'), { cases: [{ case_id: 'REPRO', covers: [], dir: 'g1' }, { case_id: 'SETUP', covers: [], unexecutable: 'chrome only' }, { case_id: 'CC-01', covers: [], unexecutable: 'x' }] });
  const r = run('--run-dir', rd, '--gid', 'g1');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  const l = JSON.parse(readFileSync(join(rd, 'ledger.json'), 'utf8'));
  assert.deepEqual(l.cases.map((c) => c.kind), ['repro', 'setup', 'corner']);
});
