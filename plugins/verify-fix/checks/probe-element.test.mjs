// Static checks of probe-element.js (the DOM behaviour is covered by verifyFix/probeElement*.spec.ts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'probe-element.js'), 'utf8');
const code = SRC.replace(/^\s*\/\/.*$/gm, '').trim();

test('probe-element.js is ONE function expression (pasteable as `(<file>)(opts)`)', () => {
  assert.match(code, /^\(function \(opts\) \{/);
  assert.match(code, /\}\)\s*;?\s*$/);
  const fn = new Function(`return ${code.replace(/;\s*$/, '')}`)();
  assert.equal(typeof fn, 'function');
});
test('ES2019: no optional chaining, nullish coalescing, let/const or arrow functions', () => {
  assert.doesNotMatch(code, /\?\.|\?\?|\blet\b|\bconst\b|=>/);
});
test('pageBusy includes the app loader [data="prophecy-logo-loader"] (L6)', () => {
  assert.match(SRC, /document\.querySelector\('\[data="prophecy-logo-loader"\]'\)/);
  assert.match(SRC, /autorizedFetch\.ts:27/);
});
