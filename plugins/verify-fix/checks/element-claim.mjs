// element-claim.mjs - gate for element claims. A claim is allowed only with source cite + probe evidence.
// claimAllowed({claim, probes, sourceCite, target?}) -> {ok, missing[]}
// target ({testId?,text?,css?} or a testId string): only probes whose `query` matches count. Required for absent.
// Scrollers with clientHeight/clientWidth <= 0 are ignored (probe ignores them too).

import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const CLAIMS = ['present', 'absent', 'scrollable', 'not_scrollable', 'disabled'];
const frameOf = (p) => p.frame ?? null;
const axisOf = (a) => a.axis ?? 'y';
const hasY = (a) => axisOf(a) === 'y' || axisOf(a) === 'both';
const hasX = (a) => axisOf(a) === 'x' || axisOf(a) === 'both';
const scrollY = (a) => a.clientHeight > 0 && a.scrollHeight > a.clientHeight;
const scrollX = (a) => a.clientWidth > 0 && a.scrollWidth > a.clientWidth;
const isScrollable = (a) => (hasY(a) && scrollY(a)) || (hasX(a) && scrollX(a));
// probe is well-formed, error-free, idle, and did not find the element
const wellFormed = (p) =>
  p && typeof p === 'object' && !p.error && !(p.scrolled && p.scrolled.error) &&
  typeof p.pageBusy === 'boolean' && Array.isArray(p.hiddenBy) && Array.isArray(p.scrollableAncestors);
const qualifying = (p) => wellFormed(p) && p.found === false && p.pageBusy === false;

const normTarget = (t) => (typeof t === 'string' ? { testId: t } : t && typeof t === 'object' ? t : null);
const matchesTarget = (p, t) => !!p.query && ['testId', 'text', 'css'].every((k) => t[k] == null || p.query[k] === t[k]);

export function claimAllowed({ claim, probes = [], sourceCite, target } = {}) {
  const missing = [];
  if (!CLAIMS.includes(claim)) return { ok: false, missing: [`claim:${claim}`] };
  if (!String(sourceCite ?? '').trim()) missing.push('source');
  const tgt = normTarget(target);
  if (claim === 'absent' && !tgt) missing.push('target');
  let list = Array.isArray(probes) ? probes.filter(Boolean) : [];
  if (tgt) list = list.filter((p) => matchesTarget(p, tgt));
  const last = list[list.length - 1];
  if (!last) {
    missing.push('probe');
    return { ok: false, missing };
  }
  const withAnc = list.filter((p) => Array.isArray(p.scrollableAncestors));

  if (claim === 'present') {
    if (!last.found) missing.push('found');
    else if (!last.visible) missing.push('visible');
  } else if (claim === 'disabled') {
    const f = list.filter((p) => p.found).pop();
    if (!f) missing.push('found');
    else if (!f.disabled) missing.push('disabled');
  } else if (claim === 'scrollable' || claim === 'not_scrollable') {
    const f = withAnc.filter((p) => p.found).pop();
    if (!f) missing.push('probe');
    else {
      const any = f.scrollableAncestors.some(isScrollable);
      if (claim === 'scrollable' && !any) missing.push('contradicted:no_scrollable_ancestor');
      if (claim === 'not_scrollable' && any) missing.push('contradicted:scrollable_ancestor');
    }
  } else {
    absentMissing(list, missing);
  }
  return { ok: missing.length === 0, missing };
}

function absentMissing(list, missing) {
  const main = list.filter((p) => frameOf(p) === null);
  const m = main[main.length - 1];
  if (!m) {
    missing.push('probe');
    return;
  }
  scopeMissing(m, missing, '');
  // every iframe listed anywhere needs its own qualifying probe
  const frames = new Set();
  for (const p of list) for (const h of p.hiddenBy ?? []) if (h.kind === 'iframe') frames.add(h.selector);
  for (const sel of frames) {
    const fp = list.filter((p) => frameOf(p) === sel && p.unreachable !== 'cross_origin');
    const l = fp[fp.length - 1];
    const probe = [];
    if (!l) probe.push('x');
    else scopeMissing(l, probe, '');
    if (probe.length) missing.push(`iframe:${sel}`);
    else absentScroll(list.filter((p) => frameOf(p) === sel), missing, `[${sel}] `);
  }
  absentScroll(main, missing, '');
}

// checks on the last probe of one document
function scopeMissing(p, out, _prefix) {
  if (p.error || (p.scrolled && p.scrolled.error)) out.push('probe_error');
  else if (typeof p.pageBusy !== 'boolean' || !Array.isArray(p.hiddenBy) || !Array.isArray(p.scrollableAncestors)) out.push('probe_error');
  else if (p.pageBusy) out.push('busy');
  if (p.found) out.push('found');
  for (const h of p.hiddenBy ?? []) if (h.kind !== 'iframe') out.push(`hidden:${h.kind}:${h.selector}`);
  if (p.scrollersTruncated) out.push('scrollers_truncated');
  if (p.textTruncated) out.push('text_truncated');
}

function absentScroll(scope, missing, prefix) {
  const seen = new Set();
  for (const p of scope) for (const a of p.scrollableAncestors ?? []) if (isScrollable(a)) seen.add(a.selector);
  const good = scope.filter(qualifying);
  for (const sel of seen) {
    const entries = good.flatMap((p) => p.scrollableAncestors.filter((a) => a.selector === sel));
    const anyE = scope.flatMap((p) => p.scrollableAncestors ?? []).filter((a) => a.selector === sel);
    // the latest qualifying entry is the truth about size (infinite scroll can grow it)
    const latest = entries[entries.length - 1] ?? anyE[anyE.length - 1];
    const needY = hasY(latest) && scrollY(latest);
    const needX = hasX(latest) && scrollX(latest);
    const endsY = entries.filter((a) => hasY(a) && a.scrollTop + a.clientHeight >= latest.scrollHeight - 1);
    if (needY && !endsY.length) missing.push(`${prefix}scroll:${sel}`);
    if (needX && !entries.some((a) => hasX(a) && (a.scrollLeft ?? 0) + a.clientWidth >= latest.scrollWidth - 1)) missing.push(`${prefix}scrollx:${sel}`);
    if (needY && anyE.some((a) => a.virtualized)) {
      const tops = entries.filter(hasY).map((a) => a.scrollTop).sort((x, y) => x - y);
      const step = Math.max(...entries.map((a) => a.clientHeight), 1) + 1;
      const covered = tops.length && tops[0] <= 0 && endsY.length && tops.every((t, i) => i === 0 || t - tops[i - 1] <= step);
      if (!covered) missing.push(`${prefix}virtualized:${sel}`);
    }
  }
}

const USAGE = 'usage: node element-claim.mjs --claim present|absent|scrollable|not_scrollable|disabled --target <testId | json> --source-cite <cite> --probes <json file: array of probe outputs>\n';
export function cli(argv) {
  const o = {};
  const flags = { '--claim': 'claim', '--target': 'target', '--source-cite': 'sourceCite', '--probes': 'probes' };
  for (let i = 0; i < argv.length; i++) {
    if (flags[argv[i]] && i + 1 < argv.length) o[flags[argv[i]]] = argv[++i];
    else { process.stderr.write(USAGE); return 2; }
  }
  if (!o.claim || o.probes === undefined) { process.stderr.write(USAGE); return 2; }
  let probes, target;
  try {
    probes = JSON.parse(readFileSync(o.probes, 'utf8'));
    if (!Array.isArray(probes)) throw new Error('probes file must hold a JSON array');
    target = o.target === undefined ? undefined : o.target.trim().startsWith('{') ? JSON.parse(o.target) : o.target;
  } catch (e) { process.stderr.write(`${e.message}\n${USAGE}`); return 2; }
  process.stdout.write(JSON.stringify(claimAllowed({ claim: o.claim, probes, sourceCite: o.sourceCite, target })) + '\n');
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(cli(process.argv.slice(2)));
