#!/usr/bin/env node
// Compare dry-run outputs of different models for the same ticket.
// Layout: <dir>/<model>/<gid>/preflight.json + case-plan.json (or plan.json for an "only repro" run).
// Shapes are exact, no fallbacks:
//   preflight.json = `run-init.mjs preflight` output {resolved:{fields,host}, existence, picked, preconditions,
//     decision:{action,reasons}, checked_at, queries, dry_run}; every field row from resolved.fields.<key>.{value,source}.
//   case-plan.json = {testplan_rows, cases:[{case_id, covers, steps?, same_run_as?, blocked_needs?, unexecutable?}]};
//   plan.json = one case (`REPRO`, covers []).
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const FIELDS = ['env', 'login', 'team', 'fabric', 'project', 'pipeline', 'version', 'browser'];
const ROWS = [...FIELDS, 'provider', 'mode', 'gate decision', 'plan rows', 'case ids', 'REPRO covers', 'corner cases',
  'plan rows covered', 'steps authored', 'uncited selectors/claims'];
const dirs = (p) => readdirSync(p).filter((f) => statSync(join(p, f)).isDirectory()).sort();
const readJson = (p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const has = (v) => v !== undefined && v !== null && v !== '';

function walk(node, fn) {
  if (Array.isArray(node)) node.forEach((n) => walk(n, fn));
  else if (node && typeof node === 'object') { fn(node); Object.values(node).forEach((n) => walk(n, fn)); }
}

export function summarize(pre, planDoc) {
  const f = pre?.resolved?.fields || {};
  const val = (k) => (has(f[k]?.value) ? `${f[k].value}` : '—');
  const cell = {};
  for (const k of FIELDS) cell[k] = has(f[k]?.value) ? `${f[k].value} [${f[k].source}]` : '—';
  cell.provider = val('provider');
  cell.mode = val('mode');
  cell['gate decision'] = pre?.decision?.action || '—';
  const isCasePlan = Array.isArray(planDoc?.cases);
  const cases = isCasePlan ? planDoc.cases : planDoc ? [{ ...planDoc, case_id: planDoc.case_id || 'REPRO', covers: [] }] : [];
  const total = isCasePlan ? planDoc.testplan_rows || [] : [];
  cell['plan rows'] = total.join(',') || '—';
  cell['case ids'] = cases.map((c) => c.case_id).join(',') || '—';
  const repro = cases.find((c) => c.case_id === 'REPRO');
  cell['REPRO covers'] = repro ? JSON.stringify(repro.covers || []) : '—';
  cell['corner cases'] = String(cases.filter((c) => /^CC-/.test(c.case_id)).length);
  const covered = new Set(cases.flatMap((c) => c.covers || []));
  cell['plan rows covered'] = `${total.filter((r) => covered.has(r)).length}/${total.length}`;
  cell['steps authored'] = String(cases.filter((c) => (c.steps || []).length > 0).length);
  let uncited = 0;
  walk(planDoc, (o) => {
    if ((has(o.selector) || has(o.selector_ref) || has(o.testId)) && !has(o.selector_source) && !/^INDEX:/.test(o.selector_ref || '')) uncited++;
    else if (has(o.claim) && !has(o.sourceCite)) uncited++;
  });
  cell['uncited selectors/claims'] = String(uncited);
  return cell;
}

export function compareMatrix(dir) {
  const models = dirs(dir);
  const gids = [...new Set(models.flatMap((m) => dirs(join(dir, m))))].sort();
  const out = [];
  let anyDiffers = false;
  for (const gid of gids) {
    const cols = {};
    for (const m of models) {
      const d = join(dir, m, gid);
      if (!existsSync(d)) { cols[m] = null; continue; }
      const planDoc = readJson(join(d, 'case-plan.json')) ?? readJson(join(d, 'plan.json'));
      cols[m] = summarize(readJson(join(d, 'preflight.json')), planDoc);
    }
    const differing = [];
    out.push(`### Ticket ${gid}`, '', `| row | ${models.join(' | ')} |`, `|---|${models.map(() => '---').join('|')}|`);
    for (const r of ROWS) {
      const vals = models.map((m) => (cols[m] ? cols[m][r] : '(missing run)'));
      out.push(`| ${r} | ${vals.join(' | ')} |`);
      if (new Set(vals).size > 1) differing.push(r);
    }
    out.push('', differing.length ? `DIFFERS: ${differing.join(', ')}` : 'CONSISTENT', '');
    if (differing.length) anyDiffers = true;
  }
  if (!gids.length) { out.push('no runs found'); anyDiffers = true; }
  return { markdown: out.join('\n'), differs: anyDiffers };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const dir = process.argv[2];
  if (!dir || !existsSync(dir)) { console.error('usage: compare-matrix.mjs <out/stamp dir>'); process.exit(2); }
  const r = compareMatrix(dir);
  console.log(r.markdown);
  process.exit(r.differs ? 1 : 0);
}
