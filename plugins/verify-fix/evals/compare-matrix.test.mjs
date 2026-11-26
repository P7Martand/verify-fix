import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { compareMatrix, summarize } from './compare-matrix.mjs';

const here = dirname(fileURLToPath(import.meta.url));
// preflight.json exactly as `run-init.mjs preflight` writes it
const pre = (provider, extra = {}) => ({
  resolved: { fields: {
    env: { value: 'https://staging.example.test', source: 'ticket' }, provider: { value: provider, source: 'ticket' },
    fabric: { value: 'f1', source: 'ticket' }, version: { value: '4.2.14.0', source: 'ticket' }, mode: { value: 'ticket', source: 'ticket' },
  }, host: 'local' },
  existence: {}, picked: {}, preconditions: [], decision: { action: 'proceed', reasons: [] },
  checked_at: '2026-11-26T00:00:00Z', queries: [], dry_run: true, ...extra,
});
// case-plan.json cases {case_id, covers, steps?, evidence?}
const plan = (opts = {}) => ({ testplan_rows: ['TP-01', 'TP-02'], cases: [
  { case_id: 'REPRO', covers: opts.reproCovers || [], steps: [{ action: 'click', selector_ref: 'INDEX:a', selector_source: 'prophecy-frontend:a.tsx:1' }], evidence: [] },
  { case_id: 'TP-01', covers: ['TP-01'], same_run_as: 'REPRO', unexecutable: 'same_run_as REPRO' },
  { case_id: 'TP-02', covers: opts.skipRow ? [] : ['TP-02'], steps: opts.noSteps ? [] : [{ action: 'click', selector_ref: 'RAW:#b', ...(opts.uncited ? {} : { selector_source: 'prophecy-frontend:b.tsx:2' }) }], evidence: [] },
  ...(opts.cc ? [{ case_id: 'CC-01', covers: [], unexecutable: 'tooling: x' }] : []),
] });
function fixture(per) {
  const d = mkdtempSync(join(tmpdir(), 'cm-'));
  for (const [model, { p, opts, preExtra }] of Object.entries(per)) {
    const g = join(d, model, '123'); mkdirSync(g, { recursive: true });
    writeFileSync(join(g, 'preflight.json'), JSON.stringify(pre(p, preExtra)));
    writeFileSync(join(g, 'case-plan.json'), JSON.stringify(plan(opts)));
  }
  return d;
}

test('identical runs are CONSISTENT, exit 0', () => {
  const d = fixture({ haiku: { p: 'snowflake' }, sonnet: { p: 'snowflake' } });
  const r = compareMatrix(d);
  assert.equal(r.differs, false);
  assert.match(r.markdown, /^CONSISTENT$/m);
  assert.match(r.markdown, /\| env \| https:\/\/staging\.example\.test \[ticket\] \|/);
  assert.match(r.markdown, /\| case ids \| REPRO,TP-01,TP-02 \|/);
  assert.match(r.markdown, /\| REPRO covers \| \[\] \|/);
  assert.match(r.markdown, /\| mode \| ticket \|/);
  assert.match(r.markdown, /plan rows covered \| 2\/2 \| 2\/2/);
  assert.match(r.markdown, /\| steps authored \| 2 \|/);
  assert.equal(spawnSync('node', [join(here, 'compare-matrix.mjs'), d]).status, 0);
});

test('differing provider, coverage, REPRO mapping, corner cases, steps and uncited are listed, exit 1', () => {
  const d = fixture({ haiku: { p: 'databricks', opts: { skipRow: true, uncited: true, reproCovers: ['TP-01'], cc: true, noSteps: false } }, opus: { p: 'snowflake' } });
  const r = compareMatrix(d);
  assert.equal(r.differs, true);
  assert.match(r.markdown, /^DIFFERS: .*provider.*REPRO covers.*corner cases.*plan rows covered.*uncited selectors\/claims$/m);
  assert.match(r.markdown, /uncited selectors\/claims \| 1 \| 0/);
  assert.match(r.markdown, /\| corner cases \| 1 \| 0 \|/);
  assert.equal(spawnSync('node', [join(here, 'compare-matrix.mjs'), d]).status, 1);
});

test('strict shape: gate decision only from decision.action, provider only from resolved.fields', () => {
  const old = { fields: { provider: { value: 'snowflake', source: 'ticket' } }, gate: { action: 'ask' }, provider: 'snowflake' };
  const c = summarize(old, plan());
  assert.equal(c['gate decision'], '—');
  assert.equal(c.provider, '—');
  assert.equal(summarize(pre('bigquery', { decision: { action: 'ask', reasons: [] } }), plan())['gate decision'], 'ask');
});

test('missing run for a model differs; bad args exit 2', () => {
  const d = fixture({ haiku: { p: 'snowflake' }, sonnet: { p: 'snowflake' } });
  mkdirSync(join(d, 'opus'));
  assert.match(compareMatrix(d).markdown, /DIFFERS/);
  assert.equal(spawnSync('node', [join(here, 'compare-matrix.mjs')]).status, 2);
});
