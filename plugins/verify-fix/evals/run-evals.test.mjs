import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runAll } from './run-evals.mjs';

test('deterministic eval suite passes (17 cases)', () => {
  const results = runAll();
  assert.equal(results.length, 17);
  assert.deepEqual(results.filter((r) => !r.ok), []);
});
