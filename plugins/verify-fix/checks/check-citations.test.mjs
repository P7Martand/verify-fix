import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, mkdirSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { checkCitations, citationsByCase } from './check-citations.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const d = mkdtempSync(join(tmpdir(), 'cit-'));
mkdirSync(join(d, 'fe/src'), { recursive: true });
writeFileSync(join(d, 'fe/src/a.tsx'), 'l1\nl2\nl3\n');
mkdirSync(join(d, 'qa'), { recursive: true });
writeFileSync(join(d, 'qa/b.md'), 'x\n');
const roots = { 'prophecy-frontend': join(d, 'fe'), qa_automation: join(d, 'qa') };
const led = (...cites) => ({ gid: '1', cases: [{ id: 'c', claims: cites.map((sourceCite) => ({ claim: 'present', sourceCite })), evidence: [] }] });

test('existing file and in-range line pass', () => {
  assert.deepEqual(checkCitations(led('prophecy-frontend:src/a.tsx', 'prophecy-frontend:src/a.tsx:3', 'b.md', 'qa_automation:b.md:1'), roots), { bad: [], unchecked: [] });
});
test('missing file and out-of-range line are bad', () => {
  const r = checkCitations(led('prophecy-frontend:src/zzz.tsx', 'prophecy-frontend:src/a.tsx:4', 'prophecy-frontend:../qa/b.md'), roots);
  assert.deepEqual(r.bad.map((b) => b.reason), ['no_file', 'line_out_of_range', 'no_file']);
});
test('alias without root is unchecked, not bad; UNVERIFIED ignored', () => {
  const r = checkCitations(led('orb-knowledge:x.md', 'UNVERIFIED'), roots);
  assert.deepEqual(r, { bad: [], unchecked: [{ cite: 'orb-knowledge:x.md', reason: 'no_root' }] });
});
test('KB text: alias-prefixed cites extracted', () => {
  const r = checkCitations('see `prophecy-frontend:src/a.tsx:2` and prophecy-frontend:nope.ts.', roots);
  assert.deepEqual(r.bad, [{ cite: 'prophecy-frontend:nope.ts', reason: 'no_file' }]);
});
test('CLI exit codes', () => {
  const f = join(d, 'l.json'); writeFileSync(f, JSON.stringify(led('prophecy-frontend:src/zzz.tsx')));
  const run = (...a) => spawnSync('node', [join(here, 'check-citations.mjs'), ...a]);
  assert.equal(run('--ledger', f, '--roots', JSON.stringify(roots)).status, 1);
  writeFileSync(f, JSON.stringify(led('prophecy-frontend:src/a.tsx')));
  assert.equal(run('--ledger', f, '--roots', JSON.stringify(roots)).status, 0);
  assert.equal(run('--ledger', f).status, 2);
});
test('symlink escaping the root is no_file', () => {
  symlinkSync(join(d, 'qa/b.md'), join(d, 'fe/src/link.md'));
  assert.deepEqual(checkCitations(led('prophecy-frontend:src/link.md'), roots).bad.map((b) => b.reason), ['no_file']);
});
test('citationsByCase tags the case', () => {
  const r = citationsByCase(led('prophecy-frontend:src/zzz.tsx', 'orb-knowledge:x.md'), roots);
  assert.deepEqual([r.bad[0].case, r.unchecked[0].case], ['c', 'c']);
});
