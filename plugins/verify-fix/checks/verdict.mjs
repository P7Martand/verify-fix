// verdict.mjs - PASS/FAIL computed from the evidence ledger, never free-hand.
import { readFileSync, writeFileSync, existsSync, realpathSync } from 'node:fs';
import { resolve, dirname, join, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { claimAllowed } from './element-claim.mjs';
import { verdictQualifier, canonicalProvider } from './provider.mjs';
import { readLedger, validateLedger, evidenceOk, readAnnotations, validateAnnotations, applyAnnotations } from './ledger.mjs';
import { citationsByCase } from './check-citations.mjs';
import { resolveRoots } from './roots.mjs';
import { checkPreconditions } from './run-init.mjs';

const has = (x) => typeof x === 'string' && x.trim() !== '';

const qualifying = (c) => (c.evidence ?? []).filter(evidenceOk);

// preconditions.json -> {caseId: reason} for every case in needed_by of a not_met / unverified entry.
// A needed_by entry may name a state ("TP-03@on", for a needed_states flag): the whole case is blocked (simple form).
export function preconditionBlocks(list = []) {
  const out = {};
  for (const p of Array.isArray(list) ? list : []) {
    if (!p || p.result === 'verified' || !Array.isArray(p.needed_by)) continue;
    for (const nb of p.needed_by) {
      const m = String(nb).match(/^(.*?)@(.+)$/);
      const id = m ? m[1] : String(nb);
      const why = `precondition ${p.result === 'not_met' ? 'not met' : 'unverified'}: ${p.name}${m ? ` (state ${m[2]}; whole case blocked)` : ''}`;
      out[id] = out[id] || why;
    }
  }
  return out;
}

// ctx: {missingEvidence:[{case,path}], badCitations:[{case,cite}], preconditionBlocked:{case:reason}}
// ownOnly: stop after the case's own bug/skip/blocked/precondition/claim/citation/evidence-file checks (same_run_as).
export function caseOutcome(c = {}, ctx = {}, { ownOnly = false } = {}) {
  if (has(c.bug_gid)) return { verdict: 'fail', reason: `bug ${c.bug_gid}` };
  const pb = ctx.preconditionBlocked?.[c.id];
  if (pb) return { verdict: 'blocked', reason: pb };
  if (has(c.skipped_reason)) return { verdict: 'skipped', reason: c.skipped_reason };
  if (has(c.blocked_needs)) return { verdict: 'blocked', reason: c.blocked_needs };
  for (const cl of c.claims ?? []) {
    if (cl.unverified === true || /UNVERIFIED/i.test(String(cl.sourceCite ?? ''))) return { verdict: 'blocked', reason: `UNVERIFIED claim: ${cl.claim}` };
    const r = claimAllowed({ claim: cl.claim, probes: cl.probes, sourceCite: cl.sourceCite, target: cl.target });
    if (!r.ok) return { verdict: 'blocked', reason: `claim ${cl.claim} not allowed: ${r.missing.join(',')}` };
  }
  const bc = (ctx.badCitations ?? []).find((x) => x.case === c.id);
  if (bc) return { verdict: 'blocked', reason: `bad citation: ${bc.cite}` };
  const me = (ctx.missingEvidence ?? []).find((x) => x.case === c.id);
  if (me) return { verdict: 'blocked', reason: `evidence missing: ${me.path}` };
  if (ownOnly) return { verdict: 'pass', reason: '' };
  const q = qualifying(c);
  if (!q.length) return { verdict: 'blocked', reason: 'no evidence' };
  if (c.result?.outcome === 'fail') return { verdict: 'fail', reason: 'outcome fail' };
  // a pass needs a file (path checked to exist by the CLI) or a claim that passed claimAllowed; {kind,value} is context only
  if (c.result?.outcome === 'pass' && !q.some((e) => has(e.path)) && !(c.claims ?? []).length) return { verdict: 'blocked', reason: 'no file evidence or passing claim (value-only)' };
  if (c.result?.outcome === 'pass') return { verdict: 'pass', reason: '' };
  return { verdict: 'blocked', reason: 'no result' };
}
export const caseVerdict = (c, ctx) => caseOutcome(c, ctx).verdict;

// same_run_as: the case's own bug/skip/blocked first; then the referenced case's verdict when it is not pass;
// else the case is judged on the referenced case's evidence + claims (+ its own) and result (its own wins).
export function resolvedOutcomes(cases, ctx = {}) {
  const base = new Map(cases.filter((c) => c.same_run_as === undefined).map((c) => [c.id, caseOutcome(c, ctx)]));
  const byId = new Map(cases.map((c) => [c.id, c]));
  return cases.map((c) => {
    if (c.same_run_as === undefined) return { c, ...base.get(c.id) };
    const own = caseOutcome(c, ctx, { ownOnly: true });
    if (own.verdict !== 'pass') return { c, ...own };
    const ref = byId.get(c.same_run_as);
    const r = base.get(c.same_run_as) ?? { verdict: 'blocked', reason: `no case ${c.same_run_as}` };
    if (r.verdict !== 'pass') return { c, verdict: r.verdict, reason: `same run as ${c.same_run_as}: ${r.reason}` };
    const merged = { ...c, claims: [...(ref.claims ?? []), ...(c.claims ?? [])], evidence: [...(ref.evidence ?? []), ...(c.evidence ?? [])], result: c.result ?? ref.result };
    return { c, ...caseOutcome(merged, ctx) };
  });
}

// Evidence `path` files must exist inside runDir. Returns {missing:[{case,path}], escaped:[{case,path}]}.
export function checkEvidenceFiles(ledger, runDir) {
  const missing = [], escaped = [];
  const root = resolve(runDir);
  let realRoot = root;
  try { realRoot = realpathSync(root); } catch { /* missing run dir: every path missing */ }
  const inside = (r, f) => f === r || f.startsWith(r + sep);
  for (const c of ledger?.cases ?? [])
    for (const e of c.evidence ?? []) {
      if (!e || !has(e.path)) continue;
      const full = resolve(root, e.path);
      if (!inside(root, full)) { escaped.push({ case: c.id, path: e.path }); continue; }
      if (!existsSync(full)) { missing.push({ case: c.id, path: e.path }); continue; }
      try { if (!inside(realRoot, realpathSync(full))) escaped.push({ case: c.id, path: e.path }); }
      catch { missing.push({ case: c.id, path: e.path }); }
    }
  return { missing, escaped };
}

export function ticketVerdict(ledger, { planRows = [], wantedProvider, usedProvider, missingEvidence = [], badCitations = [], preconditionBlocked = {} } = {}) {
  if (!Array.isArray(ledger?.cases)) throw new Error('ledger.cases must be an array');
  const ctx = { missingEvidence, badCitations, preconditionBlocked };
  const cases = resolvedOutcomes(ledger.cases, ctx);
  const rows = [...new Set(planRows)];
  const missing_rows = [];
  let covered = 0;
  for (const row of rows) {
    const hit = cases.filter(({ c }) => (c.testplan_rows ?? []).includes(row));
    if (!hit.length) missing_rows.push(row);
    else if (hit.every(({ verdict }) => verdict === 'pass')) covered++;
  }
  const repro = cases.filter(({ c }) => c.kind === 'repro');
  let verdict;
  if (cases.some((x) => x.verdict === 'fail')) verdict = 'FAIL';
  else if (!repro.length || repro.some((x) => x.verdict !== 'pass')) verdict = 'BLOCKED';
  else verdict = 'PASS';
  // provider must be known on both sides; otherwise never a plain PASS (m2: decided here, not in the CLI)
  const unverified = canonicalProvider(wantedProvider) === 'unknown' || canonicalProvider(usedProvider) === 'unknown';
  const qualifier = [rows.length ? '' : 'no plan rows', unverified ? 'provider unverified' : verdictQualifier(wantedProvider, usedProvider)].filter(Boolean).join(', ');
  return {
    verdict, covered, total: rows.length, qualifier, missing_rows,
    cases: cases.map(({ c, verdict: v, reason }) => ({ id: c.id, verdict: v, reason })),
  };
}

export function renderVerdict(v) {
  if (v.verdict !== 'PASS') return v.verdict;
  const parts = [];
  if (v.total > 0 && v.covered !== v.total) parts.push(`partial ${v.covered}/${v.total}`);
  if (v.qualifier) parts.push(v.qualifier);
  return parts.length ? `PASS (${parts.join(', ')})` : 'PASS';
}

// Headless driver verdict.json (PASS/FAIL/INCONCLUSIVE) -> ledger case.
export function fromDriverVerdict(v = {}) {
  if (!has(v.case_id)) throw new Error('driver verdict has no case_id');
  const evidence = [];
  for (const r of v.rows ?? []) {
    const p = r.screenshot || r.artifact;
    if (has(p)) evidence.push({ kind: 'screenshot', path: p });
  }
  const hasArtifact = evidence.length > 0;
  if (has(v.verdict_basis)) evidence.push({ kind: 'driver_verdict', value: v.verdict_basis });
  const c = {
    id: v.case_id, testplan_rows: v.testplan_rows ?? [], kind: v.kind ?? 'plan_row',
    steps: [], claims: [], evidence,
  };
  const res = (outcome) => ({ outcome, expected: 'driver evidence rows pass', actual: v.verdict_basis ?? '' });
  if (v.verdict === 'PASS' && hasArtifact) c.result = res('pass');
  else if (v.verdict === 'PASS') c.blocked_needs = 'driver PASS has no screenshot/artifact path';
  else if (v.verdict === 'FAIL') c.result = res('fail');
  else c.blocked_needs = v.verdict_basis || 'driver run inconclusive';
  return c;
}

// --plan-rows auto (documented form): RR/<gid>/plan-rows.json. Whatever the form, a case-plan.json next to the ledger must
// agree with the rows (every testplan_rows/covers id, and no other), and `[]` is refused when it has TP cases.
const PROVIDER_VALUES = 'databricks|snowflake|bigquery|prophecy_in_memory|unknown';
const isStrs = (a) => Array.isArray(a) && a.every((x) => typeof x === 'string' && x.trim() !== '');
export function resolvePlanRows(spec, gidDir) {
  let rows;
  if (spec === 'auto') {
    const p = join(gidDir, 'plan-rows.json');
    if (!existsSync(p)) throw new Error(`no ${p}: --plan-rows auto needs plan-rows.json ("only repro" scope: --plan-rows '[]')`);
    rows = JSON.parse(readFileSync(p, 'utf8'));
  } else rows = JSON.parse(spec.trim().startsWith('[') ? spec : readFileSync(spec, 'utf8'));
  if (!isStrs(rows)) throw new Error('plan rows not an array of strings');
  const cp = join(gidDir, 'case-plan.json');
  if (existsSync(cp)) {
    const plan = JSON.parse(readFileSync(cp, 'utf8'));
    const pcs = Array.isArray(plan?.cases) ? plan.cases : [];
    const want = new Set([...(plan?.testplan_rows ?? []), ...pcs.flatMap((c) => [...(c?.covers ?? []), ...(c?.testplan_rows ?? [])])]);
    if (!rows.length && pcs.some((c) => /^TP-/.test(String(c?.case_id)))) throw new Error(`plan rows mismatch: [] given but ${cp} has TP cases`);
    const got = new Set(rows);
    const onlyPlan = [...want].filter((x) => !got.has(x)), onlyRows = [...got].filter((x) => !want.has(x));
    if (onlyPlan.length || onlyRows.length) throw new Error(`plan rows mismatch with ${cp}: only in case-plan [${onlyPlan.join(',')}], only in plan rows [${onlyRows.join(',')}]`);
  }
  return rows;
}

// Files next to the ledger (RR/<gid>/): plan-rows.json + case-plan.json (--plan-rows), preconditions.json (cases in needed_by
// of a not_met/unverified entry are blocked), annotations.json (applied, annotation wins). The result is written to --out
// (default RR/<gid>/ticket-verdict.json, next to the ledger: --run-dir is RR on the headless path) and printed.
const USAGE = 'usage: node verdict.mjs --ledger <file> --plan-rows <auto|json|file> [--run-dir <dir>] [--roots <json|auto>] [--wanted-provider <p>] [--used-provider <p>] [--out <file>]\n';
export function cli(argv) {
  const o = {};
  const flags = { '--ledger': 'ledger', '--plan-rows': 'rows', '--wanted-provider': 'wanted', '--used-provider': 'used', '--run-dir': 'runDir', '--roots': 'roots', '--out': 'out' };
  for (let i = 0; i < argv.length; i++) {
    if (flags[argv[i]] && i + 1 < argv.length) o[flags[argv[i]]] = argv[++i];
    else { process.stderr.write(USAGE); return 2; }
  }
  if (!o.ledger || o.rows === undefined) { process.stderr.write(USAGE); return 2; }
  for (const p of [o.wanted, o.used]) if (canonicalProvider(p) === null) { process.stderr.write(`unsupported provider: ${p} (allowed: ${PROVIDER_VALUES})\n${USAGE}`); return 2; }
  let planRows, ledger, roots = null, ann = null, pre = [];
  const gidDir = dirname(resolve(o.ledger));
  try {
    planRows = resolvePlanRows(o.rows, gidDir);
    ledger = readLedger(o.ledger);
    if (existsSync(join(gidDir, 'preconditions.json'))) {
      pre = JSON.parse(readFileSync(join(gidDir, 'preconditions.json'), 'utf8'));
      const pe = checkPreconditions(pre).errors;
      if (pe.length) throw new Error(`preconditions.json: ${pe.join('; ')}`);
    }
    if (o.roots !== undefined) roots = o.roots === 'auto' ? resolveRoots({}).roots : JSON.parse(o.roots);
    ann = readAnnotations(gidDir);
  } catch (e) { process.stderr.write(`${e.message}\n${USAGE}`); return 2; }
  if (ann !== null) {
    const bad = validateAnnotations(ann, ledger);
    if (bad.length) { process.stdout.write(JSON.stringify({ errors: bad }) + '\n'); return 2; }
    ledger = applyAnnotations(ledger, ann);
  }
  const { errors } = validateLedger(ledger);
  if (errors.length) { process.stdout.write(JSON.stringify({ errors }) + '\n'); return 2; }
  const ev = checkEvidenceFiles(ledger, o.runDir ?? dirname(resolve(o.ledger)));
  if (ev.escaped.length) { process.stdout.write(JSON.stringify({ errors: ev.escaped.map((x) => `evidence path escapes run-dir: ${x.path} (case ${x.case})`) }) + '\n'); return 2; }
  // no --roots: nothing is checked, so every citation is listed as unchecked (never silently skipped)
  const cites = citationsByCase(ledger, roots ?? {});
  const r = ticketVerdict(ledger, { planRows, wantedProvider: o.wanted, usedProvider: o.used, missingEvidence: ev.missing, badCitations: cites.bad, preconditionBlocked: preconditionBlocks(pre) });
  const { verdict, covered, total, qualifier, missing_rows, cases } = r;
  const text = JSON.stringify({ verdict, rendered: renderVerdict(r), covered, total, qualifier, missing_rows, cases, unchecked_citations: cites.unchecked }) + '\n';
  try { writeFileSync(o.out ?? join(gidDir, 'ticket-verdict.json'), text); } catch (e) { process.stderr.write(`cannot write --out: ${e.message}\n`); return 2; }
  process.stdout.write(text);
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(cli(process.argv.slice(2)));
