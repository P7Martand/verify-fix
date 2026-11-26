import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { validateLedger, readLedger } from './ledger.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const good = () => ({ gid: '1', cases: [{ id: 'REPRO', testplan_rows: [], kind: 'repro', steps: ['open'], claims: [], evidence: [{ kind: 'screenshot', path: 'a.png' }], result: { outcome: 'pass', expected: 'x', actual: 'x' } }] });

test('valid ledger has no errors', () => assert.deepEqual(validateLedger(good()).errors, []));
test('shape errors listed', () => {
  const l = good(); l.cases[0].kind = 'nope'; l.cases[0].evidence = [{ kind: 'k' }]; l.cases.push({ ...l.cases[0], id: 'REPRO' });
  const e = validateLedger(l).errors.join('|');
  assert.match(e, /kind/); assert.match(e, /needs non-empty path or value/); assert.match(e, /duplicate/);
});
test('non-object and missing cases', () => {
  assert.ok(validateLedger(null).errors.length);
  assert.ok(validateLedger({ gid: '1' }).errors.some((e) => /cases/.test(e)));
});
test('readLedger + CLI', () => {
  const f = join(mkdtempSync(join(tmpdir(), 'led-')), 'ledger.json');
  writeFileSync(f, JSON.stringify(good()));
  assert.equal(readLedger(f).gid, '1');
  assert.equal(spawnSync('node', [join(here, 'ledger.mjs'), '--ledger', f]).status, 0);
  writeFileSync(f, '{"gid":"1","cases":[{}]}');
  assert.equal(spawnSync('node', [join(here, 'ledger.mjs'), '--ledger', f]).status, 1);
  assert.equal(spawnSync('node', [join(here, 'ledger.mjs'), '--bad']).status, 2);
});
test('hollow evidence and multiple repro are errors', () => {
  const l = good(); l.cases[0].evidence = [{ kind: 'k', value: '' }, { kind: '', path: 'a' }, { kind: 'k', value: 5 }];
  assert.equal(validateLedger(l).errors.filter((e) => /evidence/.test(e)).length, 3);
  const m = good(); m.cases.push({ ...m.cases[0], id: 'REPRO2' });
  assert.ok(validateLedger(m).errors.some((e) => /more than one repro/.test(e)));
});
test('claim without target is an error', () => {
  const l = good(); l.cases[0].claims = [{ claim: 'absent', sourceCite: 'x:y' }, { claim: 'present', target: {}, sourceCite: 'x:y' }];
  assert.equal(validateLedger(l).errors.filter((e) => /target/.test(e)).length, 2);
  l.cases[0].claims = [{ claim: 'absent', target: { testId: 'x' } }, { claim: 'present', target: 'x' }];
  assert.deepEqual(validateLedger(l).errors, []);
});

// M3
test('repro case covers no plan row', () => {
  const l = good(); l.cases[0].testplan_rows = ['TP-01'];
  assert.ok(validateLedger(l).errors.some((e) => /cases\[0\]\.testplan_rows: repro covers no plan row/.test(e)));
});
test('same_run_as: valid reference needs no own evidence/steps', () => {
  const l = good(); l.cases.push({ id: 'TP-01', testplan_rows: ['TP-01'], kind: 'plan_row', steps: [], claims: [], evidence: [], same_run_as: 'REPRO' });
  assert.deepEqual(validateLedger(l).errors, []);
});
test('same_run_as: unknown id, self, chain, non-string are errors', () => {
  const base = (sr) => { const l = good(); l.cases.push({ id: 'TP-01', testplan_rows: ['TP-01'], kind: 'plan_row', steps: [], claims: [], evidence: [], same_run_as: sr }); return l; };
  const errs = (l) => validateLedger(l).errors.join('|');
  assert.match(errs(base('nope')), /same_run_as: no case nope/);
  assert.match(errs(base('TP-01')), /same_run_as: cannot reference itself/);
  assert.match(errs(base(5)), /same_run_as: non-empty string/);
  const ch = base('REPRO'); ch.cases.push({ id: 'TP-02', testplan_rows: ['TP-02'], kind: 'plan_row', steps: [], claims: [], evidence: [], same_run_as: 'TP-01' });
  assert.match(errs(ch), /same_run_as: TP-01 itself has same_run_as/);
});

// m1: kind must match id
test('m1: REPRO<->repro, TP-nn<->plan_row, CC-nn<->corner, SETUP<->setup', () => {
  const one = (id, kind) => ({ gid: '1', cases: [{ id, testplan_rows: [], kind, steps: [], claims: [], evidence: [] }] });
  for (const [id, kind] of [['REPRO', 'repro'], ['TP-01', 'plan_row'], ['TP-12', 'plan_row'], ['CC-01', 'corner'], ['SETUP', 'setup']])
    assert.deepEqual(validateLedger(one(id, kind)).errors, [], `${id}/${kind}`);
  for (const [id, kind] of [['REPRO', 'plan_row'], ['TP-01', 'corner'], ['TP-01', 'repro'], ['CC-01', 'plan_row'], ['SETUP', 'corner'], ['x', 'repro'], ['c1', 'plan_row']])
    assert.ok(validateLedger(one(id, kind)).errors.some((e) => /kind .* does not match id|id .* must be/.test(e)), `${id}/${kind}: ${validateLedger(one(id, kind)).errors}`);
});
