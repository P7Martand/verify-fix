import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { caseVerdict, caseOutcome, ticketVerdict, renderVerdict, fromDriverVerdict, checkEvidenceFiles } from './verdict.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const ev = [{ kind: 'screenshot', path: 'a.png' }];
const cs = (id, rows, kind, extra = {}) => ({ id, testplan_rows: rows, kind, steps: [], claims: [], evidence: ev, result: { outcome: 'pass', expected: 'a', actual: 'a' }, ...extra });
const rows6 = ['TP-01', 'TP-02', 'TP-03', 'TP-04', 'TP-05', 'TP-06'];
const full = () => ({ gid: '1', cases: [cs('REPRO', [], 'repro'), ...rows6.map((r) => cs(r, [r], 'plan_row'))] });

test('caseVerdict basics', () => {
  assert.equal(caseVerdict(cs('a', [], 'plan_row')), 'pass');
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { result: { outcome: 'fail' } })), 'fail');
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { evidence: [] })), 'blocked');
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { result: undefined })), 'blocked');
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { blocked_needs: 'login' })), 'blocked');
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { skipped_reason: 'user ok' })), 'skipped');
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { bug_gid: '9' })), 'fail');
});
test('UNVERIFIED claim blocks its case', () => {
  const c = cs('a', [], 'plan_row', { claims: [{ claim: 'present', target: 'x', probes: [{ found: true, visible: true, query: { testId: 'x', text: null, css: null } }], sourceCite: 'UNVERIFIED' }] });
  assert.equal(caseVerdict(c), 'blocked');
});
test('claim without probe is blocked, with probe+cite passes', () => {
  const base = { claim: 'present', target: 'x', sourceCite: 'prophecy-frontend:a.tsx:1' };
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { claims: [{ ...base, probes: [] }] })), 'blocked');
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { claims: [{ ...base, probes: [{ found: true, visible: true, query: { testId: 'x', text: null, css: null } }] }] })), 'pass');
});
test('full coverage = plain PASS', () => {
  const v = ticketVerdict(full(), { planRows: rows6, wantedProvider: 'snowflake', usedProvider: 'snowflake' });
  assert.deepEqual([v.verdict, v.covered, v.total, v.missing_rows, v.qualifier], ['PASS', 6, 6, [], '']);
  assert.equal(renderVerdict(v), 'PASS');
});
test('repro missing -> BLOCKED', () => {
  const l = full(); l.cases = l.cases.filter((c) => c.kind !== 'repro');
  const v = ticketVerdict(l, { planRows: rows6 });
  assert.equal(v.verdict, 'BLOCKED'); assert.equal(renderVerdict(v), 'BLOCKED');
});
test('repro blocked -> BLOCKED', () => {
  const l = full(); l.cases[0].blocked_needs = 'no creds';
  assert.equal(ticketVerdict(l, { planRows: rows6 }).verdict, 'BLOCKED');
});
test('uncovered row -> 5/6, missing listed, partial render', () => {
  const l = full(); l.cases = l.cases.filter((c) => c.id !== 'TP-06');
  const v = ticketVerdict(l, { planRows: rows6, wantedProvider: 'snowflake', usedProvider: 'snowflake' });
  assert.deepEqual([v.verdict, v.covered, v.total, v.missing_rows], ['PASS', 5, 6, ['TP-06']]);
  assert.equal(renderVerdict(v), 'PASS (partial 5/6)');
});
test('blocked non-repro case reduces covered, not BLOCKED', () => {
  const l = full(); l.cases[2].blocked_needs = 'x';
  const v = ticketVerdict(l, { planRows: rows6 });
  assert.deepEqual([v.verdict, v.covered, v.missing_rows], ['PASS', 5, []]);
});
test('any fail -> FAIL', () => {
  const l = full(); l.cases[3].result = { outcome: 'fail' };
  const v = ticketVerdict(l, { planRows: rows6 });
  assert.equal(v.verdict, 'FAIL'); assert.equal(renderVerdict(v), 'FAIL');
});
test('provider differs -> qualifier + render', () => {
  const v = ticketVerdict(full(), { planRows: rows6, wantedProvider: 'databricks', usedProvider: 'snowflake' });
  assert.equal(v.qualifier, 'different provider: snowflake');
  assert.equal(renderVerdict(v), 'PASS (different provider: snowflake)');
  const l = full(); l.cases = l.cases.slice(0, 6);
  assert.equal(renderVerdict(ticketVerdict(l, { planRows: rows6, wantedProvider: 'databricks', usedProvider: 'snowflake' })), 'PASS (partial 5/6, different provider: snowflake)');
});
test('fromDriverVerdict maps PASS/FAIL/INCONCLUSIVE', () => {
  const rows = [{ screenshot: 's.png' }];
  assert.equal(caseVerdict(fromDriverVerdict({ case_id: 'c1', verdict: 'PASS', verdict_basis: 'ok', rows })), 'pass');
  assert.equal(caseVerdict(fromDriverVerdict({ case_id: 'c1', verdict: 'FAIL', verdict_basis: 'bad', rows })), 'fail');
  const b = fromDriverVerdict({ case_id: 'c1', verdict: 'INCONCLUSIVE', verdict_basis: 'no capture', rows: [] });
  assert.equal(caseVerdict(b), 'blocked'); assert.equal(b.id, 'c1');
});
test('CLI', () => {
  const d = mkdtempSync(join(tmpdir(), 'vd-'));
  const f = join(d, 'ledger.json'); writeFileSync(f, JSON.stringify(full())); writeFileSync(join(d, 'a.png'), 'x');
  const r = spawnSync('node', [join(here, 'verdict.mjs'), '--ledger', f, '--plan-rows', JSON.stringify(rows6), '--wanted-provider', 'databricks', '--used-provider', 'bigquery']);
  assert.equal(r.status, 0);
  const o = JSON.parse(r.stdout);
  assert.equal(o.rendered, 'PASS (different provider: bigquery)'); assert.equal(o.cases.length, 7); assert.deepEqual(o.unchecked_citations, []);
  const pf = join(d, 'rows.json'); writeFileSync(pf, JSON.stringify(rows6));
  assert.equal(spawnSync('node', [join(here, 'verdict.mjs'), '--ledger', f, '--plan-rows', pf]).status, 0);
  assert.equal(spawnSync('node', [join(here, 'verdict.mjs'), '--ledger', f]).status, 2);
  assert.equal(spawnSync('node', [join(here, 'verdict.mjs'), '--zzz']).status, 2);
});

test('unverified:true claim blocks', () => {
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { claims: [{ claim: 'present', target: 'x', unverified: true, sourceCite: 'qa:x', probes: [{ found: true, visible: true, query: { testId: 'x', text: null, css: null } }] }] })), 'blocked');
});
test('ticketVerdict throws on non-array cases', () => {
  assert.throws(() => ticketVerdict({ gid: '1', cases: {} }, { planRows: [] }), /cases must be an array/);
});
test('hollow evidence + pass outcome -> blocked', () => {
  for (const evidence of [[{ kind: 'k', value: '' }], [{ kind: '', path: 'a.png' }], [{ kind: 'k', path: '  ' }]])
    assert.equal(caseOutcome(cs('a', [], 'plan_row', { evidence })).reason, 'no evidence');
});
test('missing evidence file blocks with reason; escape detected', () => {
  const d = mkdtempSync(join(tmpdir(), 'ev-')); writeFileSync(join(d, 'a.png'), 'x');
  const l = { gid: '1', cases: [cs('r', [], 'repro'), cs('m', [], 'plan_row', { evidence: [{ kind: 's', path: 'gone.png' }] }), cs('e', [], 'corner', { evidence: [{ kind: 's', path: '../x.png' }] })] };
  const r = checkEvidenceFiles(l, d);
  assert.deepEqual(r.missing, [{ case: 'm', path: 'gone.png' }]);
  assert.deepEqual(r.escaped, [{ case: 'e', path: '../x.png' }]);
  const t = ticketVerdict(l, { planRows: ['TP-01'], missingEvidence: r.missing });
  assert.deepEqual(t.cases.find((c) => c.id === 'm'), { id: 'm', verdict: 'blocked', reason: 'evidence missing: gone.png' });
});
test('empty plan rows never plain PASS', () => {
  const v = ticketVerdict(full(), { planRows: [], wantedProvider: 'snowflake', usedProvider: 'snowflake' });
  assert.equal(v.qualifier, 'no plan rows'); assert.equal(renderVerdict(v), 'PASS (no plan rows)');
});
test('driver PASS without artifact blocks; missing case_id throws', () => {
  const c = fromDriverVerdict({ case_id: 'c1', verdict: 'PASS', verdict_basis: 'text only', rows: [{}] });
  assert.equal(caseVerdict(c), 'blocked');
  assert.throws(() => fromDriverVerdict({ verdict: 'PASS' }), /case_id/);
});
test('bad citation blocks case; unchecked listed; CLI validates ledger, needs plan rows, escape exits 2', () => {
  const d = mkdtempSync(join(tmpdir(), 'bc-')); mkdirSync(join(d, 'fe'));
  writeFileSync(join(d, 'a.png'), 'x');
  const l = full();
  l.cases[2].claims = [{ claim: 'present', target: 'x', sourceCite: 'prophecy-frontend:nope.tsx:1', probes: [{ found: true, visible: true, query: { testId: 'x', text: null, css: null } }] }];
  l.cases[3].claims = [{ claim: 'present', target: 'x', sourceCite: 'orb-knowledge:x.md', probes: [{ found: true, visible: true, query: { testId: 'x', text: null, css: null } }] }];
  const f = join(d, 'ledger.json'); writeFileSync(f, JSON.stringify(l));
  const run = (...a) => spawnSync('node', [join(here, 'verdict.mjs'), ...a]);
  const r = run('--ledger', f, '--plan-rows', JSON.stringify(rows6), '--roots', JSON.stringify({ 'prophecy-frontend': join(d, 'fe') }));
  assert.equal(r.status, 0);
  const o = JSON.parse(r.stdout);
  assert.deepEqual(o.cases[2], { id: 'TP-02', verdict: 'blocked', reason: 'bad citation: prophecy-frontend:nope.tsx:1' });
  assert.equal(o.cases[3].verdict, 'pass');
  assert.deepEqual(o.unchecked_citations.map((u) => u.cite), ['orb-knowledge:x.md']);
  // invalid ledger -> exit 2
  writeFileSync(f, JSON.stringify({ gid: '1', cases: [{ ...cs('a', [], 'repro') }, { ...cs('a', [], 'repro') }] }));
  assert.equal(run('--ledger', f, '--plan-rows', '[]').status, 2);
  // missing --plan-rows -> exit 2; explicit [] ok
  writeFileSync(f, JSON.stringify(full()));
  assert.equal(run('--ledger', f).status, 2);
  assert.equal(JSON.parse(run('--ledger', f, '--plan-rows', '[]', '--wanted-provider', 'databricks', '--used-provider', 'databricks').stdout).rendered, 'PASS (no plan rows)');
  // evidence escaping run-dir -> exit 2
  const e = full(); e.cases[0].evidence = [{ kind: 's', path: '../../etc/hosts' }]; writeFileSync(f, JSON.stringify(e));
  assert.equal(run('--ledger', f, '--plan-rows', '[]').status, 2);
});

test('absent claim without target blocks the case (needs element-claim target enforcement)', () => {
  const probes = [{ found: false, visible: false, pageBusy: false, hiddenBy: [], scrollableAncestors: [], query: { testId: 'x', text: null, css: null } }];
  const base = { claim: 'absent', sourceCite: 'prophecy-frontend:a.tsx:1', probes };
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { claims: [base] })), 'blocked');
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { claims: [{ ...base, target: { testId: 'x' } }] })), 'pass');
});

test('A4: missing/unknown provider => provider unverified, never plain PASS', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'pv-')), 'l.json');
  writeFileSync(f, JSON.stringify(full()));
  const go = (...a) => JSON.parse(spawnSync('node', [join(here, 'verdict.mjs'), '--ledger', f, '--plan-rows', JSON.stringify(rows6), '--run-dir', dirname(f), ...a], { encoding: 'utf8' }).stdout);
  const miss = go();
  assert.ok(/provider unverified/.test(miss.qualifier), JSON.stringify(miss));
  assert.ok(/^PASS \(.*provider unverified.*\)$/.test(miss.rendered) || miss.verdict !== 'PASS', miss.rendered);
  assert.match(go('--wanted-provider', 'databricks').qualifier, /provider unverified/);
  assert.match(go('--wanted-provider', 'unknown', '--used-provider', 'databricks').qualifier, /provider unverified/);
  const ok = go('--wanted-provider', 'databricks', '--used-provider', 'databricks');
  assert.doesNotMatch(ok.qualifier, /unverified/);
});

test('A3: --roots auto accepted', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'ra-')), 'l.json');
  writeFileSync(f, JSON.stringify(full()));
  const r = spawnSync('node', [join(here, 'verdict.mjs'), '--ledger', f, '--plan-rows', '[]', '--roots', 'auto'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});

// M3: REPRO covers no plan row; a TP case that is the same interaction reuses REPRO's run via same_run_as.
const dep = (id, ref, extra = {}) => ({ id, testplan_rows: [id], kind: 'plan_row', steps: [], claims: [], evidence: [], same_run_as: ref, ...extra });
const withDep = (reproExtra = {}, depExtra = {}) => ({ gid: '1', cases: [cs('REPRO', [], 'repro', reproExtra), dep('TP-01', 'REPRO', depExtra), cs('TP-02', ['TP-02'], 'plan_row')] });
test('same_run_as: dependent takes the referenced case evidence and result', () => {
  const v = ticketVerdict(withDep(), { planRows: ['TP-01', 'TP-02'] });
  assert.deepEqual(v.cases.find((c) => c.id === 'TP-01'), { id: 'TP-01', verdict: 'pass', reason: '' });
  assert.deepEqual([v.verdict, v.covered, v.total], ['PASS', 2, 2]);
});
test('same_run_as: referenced case not pass -> dependent gets the same verdict', () => {
  const b = ticketVerdict(withDep({ blocked_needs: 'precondition unverified: bucket' }), { planRows: ['TP-01', 'TP-02'] });
  assert.deepEqual(b.cases.find((c) => c.id === 'TP-01'), { id: 'TP-01', verdict: 'blocked', reason: 'same run as REPRO: precondition unverified: bucket' });
  assert.equal(b.covered, 1);
  const f = ticketVerdict(withDep({ result: { outcome: 'fail' } }), { planRows: ['TP-01', 'TP-02'] });
  assert.equal(f.cases.find((c) => c.id === 'TP-01').verdict, 'fail');
  assert.equal(f.verdict, 'FAIL');
});
test('same_run_as: the dependent case own blocked/bug still wins', () => {
  const v = ticketVerdict(withDep({}, { blocked_needs: 'needs a second bucket' }), { planRows: ['TP-01', 'TP-02'] });
  assert.equal(v.cases.find((c) => c.id === 'TP-01').reason, 'needs a second bucket');
  assert.equal(ticketVerdict(withDep({}, { bug_gid: '7' }), { planRows: ['TP-01'] }).cases.find((c) => c.id === 'TP-01').verdict, 'fail');
});
test('same_run_as: CLI accepts it; evidence file of the referenced case is the one checked', () => {
  const d = mkdtempSync(join(tmpdir(), 'sr-')); writeFileSync(join(d, 'a.png'), 'x');
  const f = join(d, 'ledger.json'); writeFileSync(f, JSON.stringify(withDep()));
  const r = spawnSync('node', [join(here, 'verdict.mjs'), '--ledger', f, '--plan-rows', '["TP-01","TP-02"]', '--wanted-provider', 'snowflake', '--used-provider', 'snowflake'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.equal(JSON.parse(r.stdout).rendered, 'PASS');
});

// C2: verdict.mjs applies <ledger dir>/annotations.json (annotation wins over the ledger)
test('C2: annotations.json bug_gid makes the case fail even when ledger.json lacks it; bad annotations exit 2', () => {
  const d = mkdtempSync(join(tmpdir(), 'an-')); writeFileSync(join(d, 'a.png'), 'x');
  const f = join(d, 'ledger.json'); writeFileSync(f, JSON.stringify(full()));
  const go = () => spawnSync('node', [join(here, 'verdict.mjs'), '--ledger', f, '--plan-rows', JSON.stringify(rows6), '--wanted-provider', 'snowflake', '--used-provider', 'snowflake'], { encoding: 'utf8' });
  writeFileSync(join(d, 'annotations.json'), JSON.stringify({ 'TP-02': { bug_gid: '9' } }));
  let r = go();
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.equal(o.rendered, 'FAIL');
  assert.deepEqual(o.cases.find((c) => c.id === 'TP-02'), { id: 'TP-02', verdict: 'fail', reason: 'bug 9' });
  writeFileSync(join(d, 'annotations.json'), JSON.stringify({ 'TP-02': { outcome: 'pass' } }));
  assert.equal(go().status, 2);
  writeFileSync(join(d, 'annotations.json'), JSON.stringify({ 'NOPE': { bug_gid: '9' } }));
  assert.equal(go().status, 2);
});

// C3: the verdict file is always written by the script
test('C3: verdict CLI writes ticket-verdict.json next to the ledger by default, or to --out', () => {
  const d = mkdtempSync(join(tmpdir(), 'out-')); writeFileSync(join(d, 'a.png'), 'x');
  const f = join(d, 'ledger.json'); writeFileSync(f, JSON.stringify(full()));
  const args = ['--ledger', f, '--plan-rows', JSON.stringify(rows6), '--wanted-provider', 'snowflake', '--used-provider', 'snowflake'];
  const r = spawnSync('node', [join(here, 'verdict.mjs'), ...args], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const tv = JSON.parse(readFileSync(join(d, 'ticket-verdict.json'), 'utf8'));
  assert.deepEqual(tv, JSON.parse(r.stdout));
  assert.equal(tv.rendered, 'PASS');
  const out = join(d, 'elsewhere.json');
  assert.equal(spawnSync('node', [join(here, 'verdict.mjs'), ...args, '--out', out]).status, 0);
  assert.equal(JSON.parse(readFileSync(out, 'utf8')).rendered, 'PASS');
});

// ---- final review I4/I5/I8/I11 ----
const vcli = (...a) => spawnSync('node', [join(here, 'verdict.mjs'), ...a], { encoding: 'utf8' });
const prov = ['--wanted-provider', 'snowflake', '--used-provider', 'snowflake'];
function runDir(ledger) {
  const d = mkdtempSync(join(tmpdir(), 'fr-')); writeFileSync(join(d, 'a.png'), 'x');
  const f = join(d, 'ledger.json'); writeFileSync(f, JSON.stringify(ledger));
  return { d, f };
}
const pre = (o) => ({ kind: 'test_data', name: 'bucket', needed_by: ['TP-01'], how_checked: 'c', result: 'not_met', evidence: '', ...o });

test('I4: a case in needed_by of a not_met/unverified precondition is blocked whatever its outcome', () => {
  const { d, f } = runDir(full());
  writeFileSync(join(d, 'preconditions.json'), JSON.stringify([pre({ needed_by: ['TP-01'] }), pre({ name: 'flag', kind: 'test_data', needed_by: ['TP-03@on'], result: 'unverified' }),
    pre({ name: 'ok', needed_by: ['TP-04'], result: 'verified' })]));
  const r = vcli('--ledger', f, '--plan-rows', JSON.stringify(rows6), ...prov);
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.deepEqual(o.cases.find((c) => c.id === 'TP-01'), { id: 'TP-01', verdict: 'blocked', reason: 'precondition not met: bucket' });
  assert.deepEqual(o.cases.find((c) => c.id === 'TP-03'), { id: 'TP-03', verdict: 'blocked', reason: 'precondition unverified: flag (state on; whole case blocked)' });
  assert.equal(o.cases.find((c) => c.id === 'TP-04').verdict, 'pass');
  assert.equal(o.rendered, 'PASS (partial 4/6)');
  // repro in needed_by -> ticket BLOCKED
  writeFileSync(join(d, 'preconditions.json'), JSON.stringify([pre({ needed_by: ['TP-01', 'REPRO'] })]));
  assert.equal(JSON.parse(vcli('--ledger', f, '--plan-rows', JSON.stringify(rows6), ...prov).stdout).rendered, 'BLOCKED');
  // invalid preconditions.json -> exit 2
  writeFileSync(join(d, 'preconditions.json'), JSON.stringify([{ name: 'x' }]));
  assert.equal(vcli('--ledger', f, '--plan-rows', JSON.stringify(rows6), ...prov).status, 2);
});

test('I5: value-only evidence never passes; a passing claim or an existing file does', () => {
  const vo = [{ kind: 'note', value: 'looked fine' }];
  assert.deepEqual(caseOutcome(cs('a', [], 'plan_row', { evidence: vo })), { verdict: 'blocked', reason: 'no file evidence or passing claim (value-only)' });
  const claim = { claim: 'present', target: 'x', sourceCite: 'prophecy-frontend:a.tsx:1', probes: [{ found: true, visible: true, query: { testId: 'x', text: null, css: null } }] };
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { evidence: vo, claims: [claim] })), 'pass');
  assert.equal(caseVerdict(cs('a', [], 'plan_row', { evidence: vo, result: { outcome: 'fail' } })), 'fail');
  // the reviewer's ledger: REPRO + TP-01 with value-only notes -> BLOCKED, never PASS
  const l = { gid: '1', cases: [cs('REPRO', [], 'repro', { evidence: vo }), cs('TP-01', ['TP-01'], 'plan_row', { evidence: vo })] };
  assert.equal(ticketVerdict(l, { planRows: ['TP-01'] }).verdict, 'BLOCKED');
});

test('I8: --plan-rows auto reads plan-rows.json next to the ledger; case-plan.json must agree', () => {
  const { d, f } = runDir(full());
  assert.equal(vcli('--ledger', f, '--plan-rows', 'auto', ...prov).status, 2); // no plan-rows.json
  writeFileSync(join(d, 'plan-rows.json'), JSON.stringify(rows6));
  let r = vcli('--ledger', f, '--plan-rows', 'auto', ...prov);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).total, 6);
  writeFileSync(join(d, 'case-plan.json'), JSON.stringify({ testplan_rows: rows6, cases: [{ case_id: 'REPRO', covers: [] }, ...rows6.slice(0, 5).map((x) => ({ case_id: x, covers: [x] })), { case_id: 'TP-07', covers: ['TP-07'] }] }));
  r = vcli('--ledger', f, '--plan-rows', 'auto', ...prov);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /plan rows mismatch/);
  writeFileSync(join(d, 'case-plan.json'), JSON.stringify({ testplan_rows: rows6, cases: [{ case_id: 'REPRO', covers: [] }, ...rows6.map((x) => ({ case_id: x, covers: [x] }))] }));
  assert.equal(vcli('--ledger', f, '--plan-rows', 'auto', ...prov).status, 0);
  // explicit [] with TP cases in case-plan.json -> rejected; explicit mismatch -> rejected
  r = vcli('--ledger', f, '--plan-rows', '[]', ...prov);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /plan rows mismatch|TP cases/);
  assert.equal(vcli('--ledger', f, '--plan-rows', '["TP-01"]', ...prov).status, 2);
});

test('I11: without --roots every citation is listed as unchecked, never silently skipped', () => {
  const l = full();
  l.cases[2].claims = [{ claim: 'present', target: 'x', sourceCite: 'prophecy-frontend:nope.tsx:1', probes: [{ found: true, visible: true, query: { testId: 'x', text: null, css: null } }] }];
  l.cases[3].evidence = [...l.cases[3].evidence, { kind: 'cite', value: 'qa_automation:README.md' }];
  const { f } = runDir(l);
  const o = JSON.parse(vcli('--ledger', f, '--plan-rows', JSON.stringify(rows6), ...prov).stdout);
  assert.deepEqual(o.unchecked_citations.map((u) => [u.case, u.cite]), [['TP-02', 'prophecy-frontend:nope.tsx:1'], ['TP-03', 'qa_automation:README.md']]);
});

// m2: provider comparison case-insensitive via the normaliser; unverified qualifier lives in ticketVerdict; CLI rejects others
test('m2: provider qualifier in ticketVerdict, case-insensitive; CLI rejects an unsupported provider', () => {
  const v = ticketVerdict(full(), { planRows: rows6 });
  assert.equal(v.qualifier, 'provider unverified');
  assert.equal(renderVerdict(v), 'PASS (provider unverified)');
  assert.equal(ticketVerdict(full(), { planRows: rows6, wantedProvider: 'Databricks', usedProvider: 'databricks' }).qualifier, '');
  assert.equal(ticketVerdict(full(), { planRows: rows6, wantedProvider: 'SNOWFLAKE', usedProvider: 'sf' }).qualifier, '');
  assert.equal(ticketVerdict(full(), { planRows: rows6, wantedProvider: 'databricks', usedProvider: 'Unknown' }).qualifier, 'provider unverified');
  const { f } = runDir(full());
  const go = (w, u) => vcli('--ledger', f, '--plan-rows', JSON.stringify(rows6), '--wanted-provider', w, '--used-provider', u);
  assert.equal(JSON.parse(go('BigQuery', 'bigquery').stdout).rendered, 'PASS');
  const r = go('oracle', 'databricks');
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unsupported provider: oracle/);
});
