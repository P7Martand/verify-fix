import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { groupCases, planBatches, setupHash } from './group-cases.mjs';

const ids = (gs) => gs.map((g) => g.map((c) => c.id));

test('two share setup, repro group first', () => {
  const cases = [
    { id: 'a', project: 'p1', pipeline: 'x' },
    { id: 'b', project: 'p2', pipeline: 'y', kind: 'repro' },
    { id: 'c', project: 'p1', pipeline: 'x' },
  ];
  assert.deepEqual(ids(groupCases(cases)), [['b'], ['a', 'c']]);
});

test('first-appearance order kept when no repro; setup differentiates', () => {
  const cases = [
    { id: 'a', project: 'p', pipeline: 'x', setup: ['s1'] },
    { id: 'b', project: 'p', pipeline: 'x' },
    { id: 'c', project: 'p', pipeline: 'x', setup: ['s1'] },
  ];
  assert.deepEqual(ids(groupCases(cases)), [['a', 'c'], ['b']]);
});

test('hash is stable across key order and absent setup == empty', () => {
  assert.equal(setupHash({ project: 'p', pipeline: 'x' }), setupHash({ pipeline: 'x', setup: [], project: 'p', id: 1 }));
  assert.notEqual(setupHash({ project: 'p' }), setupHash({ project: 'q' }));
});

test('planBatches: <=8 per call, assert ends batch', () => {
  const steps = Array.from({ length: 10 }, (_, i) => ({ do: `s${i}` }));
  steps[2] = { do: 'a', assert: true };
  const b = planBatches({ steps });
  assert.deepEqual(b.map((x) => x.length), [3, 7]);
  assert.ok(b.every((x) => x.length <= 8));
  assert.equal(planBatches({ steps: Array.from({ length: 17 }, (_, i) => `s${i}`) }).map((x) => x.length).join(), '8,8,1');
  assert.deepEqual(planBatches([{ id: 'k', steps: ['a'] }]), [{ id: 'k', batches: [['a']] }]);
});

test('cli prints ids; bad flag exits 2', () => {
  const f = join(dirname(fileURLToPath(import.meta.url)), 'group-cases.mjs');
  const ok = spawnSync('node', [f, '--cases', JSON.stringify([{ id: 'a' }, { id: 'b', kind: 'repro', project: 'z' }])], { encoding: 'utf8' });
  assert.equal(ok.status, 0);
  assert.deepEqual(JSON.parse(ok.stdout), [['b'], ['a']]);
  assert.equal(spawnSync('node', [f, '--nope'], { encoding: 'utf8' }).status, 2);
});
