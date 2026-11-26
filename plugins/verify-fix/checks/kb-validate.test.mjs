import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { kbValidate } from './kb-validate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const fm = (lv, extra = '') => `---\nname: n\ndescription: d\n${lv ? `last_verified: ${lv}\n` : ''}---\nbody ${extra}\n`;

function kb() {
  const d = mkdtempSync(join(tmpdir(), 'kb-'));
  mkdirSync(join(d, 'sub'));
  writeFileSync(join(d, 'good.md'), fm('prophecy-frontend@abcdef123456 2026-11-01'));
  writeFileSync(join(d, 'sub/old.md'), fm('prophecy-frontend@111111111111 2026-10-01'));
  writeFileSync(join(d, 'sub/other-repo.md'), fm('prophecy@111111111111 2026-10-01'));
  writeFileSync(join(d, 'nolv.md'), fm(null));
  writeFileSync(join(d, 'badlv.md'), fm('whatever'));
  writeFileSync(join(d, 'nofm.md'), 'just text\n');
  writeFileSync(join(d, 'README.md'), 'skipped');
  writeFileSync(join(d, 'index.json'), '{}');
  return d;
}

test('errors for missing/bad front matter; README + json skipped', () => {
  const r = kbValidate(kb());
  const by = Object.fromEntries(r.errors.map((e) => [e.file, e.error]));
  assert.match(by['nolv.md'], /missing last_verified/);
  assert.match(by['badlv.md'], /bad last_verified/);
  assert.match(by['nofm.md'], /front matter/);
  assert.equal(r.errors.length, 3);
  assert.deepEqual(r.stale, []);
});

test('stale: frontend repo with different sha only', () => {
  const r = kbValidate(kb(), { frontendSha: 'abcdef123456' });
  assert.deepEqual(r.stale.map((s) => s.file), [join('sub', 'old.md')]);
  assert.equal(kbValidate(kb(), { frontendSha: 'abcdef1' }).stale.length, 1);
});

test('citations checked only when roots given', () => {
  const d = mkdtempSync(join(tmpdir(), 'kb-'));
  const root = mkdtempSync(join(tmpdir(), 'root-'));
  writeFileSync(join(root, 'real.ts'), 'x\n');
  writeFileSync(join(d, 'a.md'), fm('prophecy@abcdef1 2026-11-01', 'see prophecy-frontend:real.ts and prophecy-frontend:ghost.ts'));
  assert.equal(kbValidate(d).errors.length, 0);
  const r = kbValidate(d, { roots: { 'prophecy-frontend': root } });
  assert.equal(r.errors.length, 1);
  assert.match(r.errors[0].error, /ghost\.ts: no_file/);
});

test('cli: exit 1 on errors, 0 clean, 2 bad flag', () => {
  const f = join(HERE, 'kb-validate.mjs');
  const run = (...a) => spawnSync('node', [f, ...a], { encoding: 'utf8' });
  const bad = run('--kb', kb());
  assert.equal(bad.status, 1);
  assert.equal(JSON.parse(bad.stdout).errors.length, 3);
  const d = mkdtempSync(join(tmpdir(), 'kb-'));
  writeFileSync(join(d, 'x.md'), fm('prophecy-frontend@abcdef1 2026-11-01'));
  const ok = run('--kb', d, '--frontend-sha', 'ffffffffffff');
  assert.equal(ok.status, 0);
  assert.equal(JSON.parse(ok.stdout).stale.length, 1);
  assert.equal(run('--x').status, 2);
});
