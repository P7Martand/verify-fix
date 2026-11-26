import { test } from 'node:test';
import assert from 'node:assert/strict';
import { claimAllowed } from './element-claim.mjs';

const anc = (top) => ({ selector: '[data-test-id="list"]', scrollTop: top, scrollHeight: 1000, clientHeight: 200, overflowY: 'auto' });
const probe = (o = {}) => ({ query: { testId: 'x', text: null, css: null }, found: false, count: 0, visible: false, inViewport: false, disabled: false, rect: null, scrollableAncestors: [], virtualized: false, hiddenBy: [], pageBusy: false, ...o });
const cite = 'src/Foo.tsx:12';

test('absent without scroll-to-end probe is refused with scroll:<selector>', () => {
  const r = claimAllowed({ claim: 'absent', target: 'x', sourceCite: cite, probes: [probe({ scrollableAncestors: [anc(0)] })] });
  assert.equal(r.ok, false);
  assert.deepEqual(r.missing, ['scroll:[data-test-id="list"]']);
});

test('absent with end probe, cite, idle page passes', () => {
  const r = claimAllowed({ claim: 'absent', target: 'x', sourceCite: cite, probes: [probe({ scrollableAncestors: [anc(0)] }), probe({ scrollableAncestors: [anc(800)] })] });
  assert.deepEqual(r, { ok: true, missing: [] });
});

test('no cite -> source missing (any claim)', () => {
  for (const claim of ['absent', 'present', 'scrollable', 'not_scrollable', 'disabled']) {
    const r = claimAllowed({ claim, probes: [probe({ found: true, visible: true, disabled: true, scrollableAncestors: [anc(0)] })] });
    assert.ok(r.missing.includes('source'), claim);
  }
});

test('absent blocked by busy page, found, unresolved hiddenBy', () => {
  assert.ok(claimAllowed({ claim: 'absent', target: 'x', sourceCite: cite, probes: [probe({ pageBusy: true })] }).missing.includes('busy'));
  assert.ok(claimAllowed({ claim: 'absent', target: 'x', sourceCite: cite, probes: [probe({ found: true })] }).missing.includes('found'));
  const r = claimAllowed({ claim: 'absent', target: 'x', sourceCite: cite, probes: [probe({ hiddenBy: [{ kind: 'iframe', selector: '#f' }] })] });
  assert.deepEqual(r.missing, ['iframe:#f']);
});

test('present needs found AND visible', () => {
  assert.deepEqual(claimAllowed({ claim: 'present', sourceCite: cite, probes: [probe({ found: true, visible: false })] }).missing, ['visible']);
  assert.equal(claimAllowed({ claim: 'present', sourceCite: cite, probes: [probe({ found: true, visible: true })] }).ok, true);
  assert.deepEqual(claimAllowed({ claim: 'present', sourceCite: cite, probes: [probe()] }).missing, ['found']);
});

test('disabled needs found probe', () => {
  assert.deepEqual(claimAllowed({ claim: 'disabled', sourceCite: cite, probes: [probe()] }).missing, ['found']);
  assert.equal(claimAllowed({ claim: 'disabled', sourceCite: cite, probes: [probe({ found: true, disabled: true })] }).ok, true);
});

test('scrollable / not_scrollable come from probe numbers', () => {
  const s = [probe({ found: true, visible: true, scrollableAncestors: [anc(0)] })];
  assert.equal(claimAllowed({ claim: 'scrollable', sourceCite: cite, probes: s }).ok, true);
  assert.equal(claimAllowed({ claim: 'not_scrollable', sourceCite: cite, probes: s }).ok, false);
  const n = [probe({ found: true, visible: true })];
  assert.equal(claimAllowed({ claim: 'not_scrollable', sourceCite: cite, probes: n }).ok, true);
  assert.equal(claimAllowed({ claim: 'scrollable', sourceCite: cite, probes: n }).ok, false);
  assert.deepEqual(claimAllowed({ claim: 'scrollable', sourceCite: cite, probes: [] }).missing, ['probe']);
});

test('unknown claim and no probes', () => {
  assert.equal(claimAllowed({ claim: 'x', sourceCite: cite }).ok, false);
  assert.ok(claimAllowed({ claim: 'absent', target: 'x', sourceCite: cite }).missing.includes('probe'));
});

const A = (o) => ({ selector: '#s', axis: 'y', scrollTop: 0, scrollHeight: 1000, clientHeight: 200, overflowY: 'auto', scrollLeft: 0, scrollWidth: 200, clientWidth: 200, overflowX: 'hidden', ...o });
const abs = (probes, target = 'x') => claimAllowed({ claim: 'absent', sourceCite: cite, probes, target });

test('1 malformed / errored probe never passes absent', () => {
  const q = { testId: 'x', text: null, css: null };
  assert.ok(abs([{ found: false, query: q }]).missing.includes('probe_error'));
  assert.equal(abs([{ found: false }]).ok, false);
  assert.ok(abs([probe({ error: 'frame_inaccessible:#f' })]).missing.includes('probe_error'));
  assert.ok(abs([probe({ scrolled: { selector: '#s', error: 'not_found' } })]).missing.includes('probe_error'));
  assert.ok(abs([probe({ pageBusy: undefined })]).missing.includes('probe_error'));
  assert.deepEqual(abs([]).missing, ['probe']);
});

test('2 frame-scoped probe does not certify the main page; iframe needs its own probe', () => {
  const ifr = { hiddenBy: [{ kind: 'iframe', selector: '#f' }] };
  assert.deepEqual(abs([probe({ ...ifr })]).missing, ['iframe:#f']);
  assert.equal(abs([probe({ ...ifr }), probe({ frame: '#f' })]).ok, true);
  assert.deepEqual(abs([probe({ ...ifr }), probe({ frame: '#f', error: 'frame_inaccessible:#f', unreachable: 'cross_origin' })]).missing, ['iframe:#f']);
  // only a frame probe, no main probe
  assert.deepEqual(abs([probe({ frame: '#f' })]).missing, ['probe']);
  // frame's own scroller must be ended
  const r = abs([probe({ ...ifr }), probe({ frame: '#f', scrollableAncestors: [A({})] })]);
  assert.deepEqual(r.missing, ['[#f] scroll:#s']);
});

test('3 virtualized scroller needs stepped scan 0..end', () => {
  const v = (t) => probe({ scrollableAncestors: [A({ scrollTop: t, virtualized: true })] });
  assert.deepEqual(abs([v(0), v(800)]).missing, ['virtualized:#s']);
  assert.equal(abs([v(0), v(200), v(400), v(600), v(800)]).ok, true);
  assert.deepEqual(abs([v(200), v(400), v(600), v(800)]).missing, ['virtualized:#s']);
  assert.deepEqual(abs([v(0), v(200), v(400), v(600)]).missing, ['scroll:#s', 'virtualized:#s']);
});

test('4 horizontal axis needs scroll-to-end on x', () => {
  const h = (l) => probe({ scrollableAncestors: [A({ axis: 'x', overflowX: 'auto', scrollWidth: 900, scrollLeft: l })] });
  assert.deepEqual(abs([h(0)]).missing, ['scrollx:#s']);
  assert.equal(abs([h(0), h(700)]).ok, true);
  const both = (t, l) => probe({ scrollableAncestors: [A({ axis: 'both', scrollWidth: 900, scrollTop: t, scrollLeft: l })] });
  assert.deepEqual(abs([both(800, 0)]).missing, ['scrollx:#s']);
  assert.deepEqual(abs([both(0, 700)]).missing, ['scroll:#s']);
  assert.equal(abs([both(800, 0), both(0, 700)]).ok, true);
});

test('4b shadow_root host blocks absent', () => {
  assert.deepEqual(abs([probe({ hiddenBy: [{ kind: 'shadow_root', selector: 'x-a' }] })]).missing, ['hidden:shadow_root:x-a']);
});

test('5 scroll-end probe must itself be qualifying and same frame', () => {
  const end = { scrollableAncestors: [A({ scrollTop: 800 })] };
  assert.deepEqual(abs([probe({ ...end, found: true }), probe({ scrollableAncestors: [A({})] })]).missing, ['scroll:#s']);
  assert.deepEqual(abs([probe({ ...end, pageBusy: true }), probe({ scrollableAncestors: [A({})] })]).missing, ['scroll:#s']);
  assert.deepEqual(abs([probe({ ...end, scrolled: { error: 'not_found' } }), probe({ scrollableAncestors: [A({})] })]).missing, ['scroll:#s']);
  assert.deepEqual(abs([probe({ ...end, frame: '#other' }), probe({ scrollableAncestors: [A({})] })]).missing, ['scroll:#s']);
});

test('6 truncation blocks absent', () => {
  assert.deepEqual(abs([probe({ scrollersTruncated: true })]).missing, ['scrollers_truncated']);
  assert.deepEqual(abs([probe({ textTruncated: true })]).missing, ['text_truncated']);
});

test('zero-size scrollers are ignored by gate', () => {
  assert.equal(abs([probe({ scrollableAncestors: [A({ clientHeight: 0 })] })]).ok, true);
});

test('R1 stale scroll state: scroller grew after the end probe', () => {
  const e = (h, t) => probe({ scrollableAncestors: [A({ selector: '#l', scrollTop: t, scrollHeight: h, clientHeight: 100 })] });
  assert.deepEqual(abs([e(1000, 900), e(5000, 900)]).missing, ['scroll:#l']);
  assert.equal(abs([e(1000, 900), e(5000, 4900)]).ok, true);
  const v = (h, t) => probe({ scrollableAncestors: [A({ selector: '#l', scrollTop: t, scrollHeight: h, clientHeight: 100, virtualized: true })] });
  const m = abs([v(300, 0), v(300, 100), v(300, 200), v(600, 200)]).missing;
  assert.ok(m.includes('scroll:#l') && m.includes('virtualized:#l'));
});

test('R2 probe errors (bad_selector, no_query) are non-qualifying', () => {
  assert.ok(abs([probe({ error: 'bad_selector' })]).missing.includes('probe_error'));
  assert.ok(abs([probe({ error: 'no_query' })]).missing.includes('probe_error'));
});

test('R3 target: absent requires it; only matching probes count', () => {
  assert.deepEqual(claimAllowed({ claim: 'absent', sourceCite: cite, probes: [probe()] }).missing, ['target']);
  assert.deepEqual(abs([probe()], 'other').missing, ['probe']);
  assert.deepEqual(abs([probe()], { text: 'Save' }).missing, ['probe']);
  assert.equal(abs([probe()], { testId: 'x' }).ok, true);
  // a probe for another element cannot supply the scroll-end evidence
  const other = probe({ query: { testId: 'y', text: null, css: null }, scrollableAncestors: [A({ scrollTop: 800 })] });
  assert.deepEqual(abs([probe({ scrollableAncestors: [A({})] }), other]).missing, ['scroll:#s']);
  // other claims stay backward compatible without target, and filter when given
  assert.equal(claimAllowed({ claim: 'present', sourceCite: cite, probes: [probe({ found: true, visible: true })] }).ok, true);
  assert.deepEqual(claimAllowed({ claim: 'present', sourceCite: cite, target: 'zzz', probes: [probe({ found: true, visible: true })] }).missing, ['probe']);
});

import { spawnSync as _sp } from 'node:child_process';
import { writeFileSync as _wf, mkdtempSync as _mk } from 'node:fs';
import { tmpdir as _td } from 'node:os';
import { join as _j, dirname as _dn } from 'node:path';
import { fileURLToPath as _fu } from 'node:url';
test('A1 CLI prints {ok,missing}, exit 0 either way; bad flag exit 2', () => {
  const d = _mk(_j(_td(), 'ec-'));
  const pf = _j(d, 'p.json');
  _wf(pf, JSON.stringify([{ found: true, visible: true, query: { testId: 'x', text: null, css: null }, pageBusy: false, hiddenBy: [], scrollableAncestors: [] }]));
  const cli = _j(_dn(_fu(import.meta.url)), 'element-claim.mjs');
  const run = (...a) => _sp('node', [cli, ...a], { encoding: 'utf8' });
  const ok = run('--claim', 'present', '--target', 'x', '--source-cite', 'prophecy-frontend:a.tsx:1', '--probes', pf);
  assert.equal(ok.status, 0);
  assert.deepEqual(JSON.parse(ok.stdout), { ok: true, missing: [] });
  const bad = run('--claim', 'absent', '--target', '{"testId":"x"}', '--source-cite', 'c', '--probes', pf);
  assert.equal(bad.status, 0);
  assert.equal(JSON.parse(bad.stdout).ok, false);
  assert.equal(run('--claim', 'present').status, 2);
  assert.equal(run('--zzz').status, 2);
});
