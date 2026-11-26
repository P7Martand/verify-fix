#!/usr/bin/env node
// Regression suite for the deterministic decision modules. Runs the real CLIs in checks/.
// Layer 1: evals/cases/*.json  -> provider.mjs + resolve-config.mjs + gate.mjs
// Layer 2: evals/verdict-cases/*.json -> verdict.mjs (+ element-claim.mjs)
import { readdirSync, readFileSync, writeFileSync, mkdtempSync, mkdirSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const checks = join(here, '..', 'checks');
const shippedDefaults = join(here, '..', 'defaults.yaml');

function cli(script, args) {
  const r = spawnSync('node', [join(checks, script), ...args], { encoding: 'utf8' });
  if (r.status !== 0 && !r.stdout) throw new Error(`${script} exit ${r.status}: ${(r.stderr || '').trim().split('\n')[0]}`);
  return { status: r.status, out: r.stdout.trim() ? JSON.parse(r.stdout) : null };
}
const wj = (dir, name, v) => { const p = join(dir, name); writeFileSync(p, JSON.stringify(v)); return p; };
function yamlOf(d) {
  const lines = [];
  for (const [k, v] of Object.entries(d)) {
    if (v && typeof v === 'object') { lines.push(`${k}:`); for (const [k2, v2] of Object.entries(v)) lines.push(`  ${k2}: ${v2 ?? 'null'}`); }
    else lines.push(`${k}: ${v ?? 'null'}`);
  }
  return lines.join('\n') + '\n';
}
const load = (dir) => readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));

export function runConfigCase(c) {
  const tmp = mkdtempSync(join(tmpdir(), 'vf-eval-'));
  try {
    const { user = {}, ticket = {}, ticketText = '', fields, defaults, existence = {}, host = 'local' } = c.input;
    const det = cli('provider.mjs', ['--input', JSON.stringify({ ticketText, fields, user: user.provider ? { provider: user.provider } : undefined })]).out;
    const t = { ...ticket };
    if (!t.provider && det.provider !== 'unknown') t.provider = det.provider;
    let defPath = shippedDefaults;
    if (defaults) { defPath = join(tmp, 'defaults.yaml'); writeFileSync(defPath, yamlOf(defaults)); }
    const rc = cli('resolve-config.mjs', ['--user', wj(tmp, 'u.json', user), '--ticket', wj(tmp, 't.json', t), '--defaults', defPath, '--host', host, '--existence', wj(tmp, 'e.json', existence)]).out;
    const gate = cli('gate.mjs', ['--resolved', wj(tmp, 'r.json', rc), '--existence', join(tmp, 'e.json'), '--host', host]).out;
    const provider = rc.resolved.fields.provider.value ?? det.provider;
    const problems = [];
    const x = c.expected;
    if (provider !== x.provider) problems.push(`provider ${provider} != ${x.provider}`);
    if (gate.action !== x.decision) problems.push(`decision ${gate.action} != ${x.decision}`);
    for (const re of x.table_must_match || []) if (!new RegExp(re, 'm').test(rc.table)) problems.push(`table lacks /${re}/`);
    const reasons = gate.reasons.join('\n').toLowerCase();
    for (const s of x.reasons_must_include || []) if (!reasons.includes(s.toLowerCase())) problems.push(`reasons lack "${s}"`);
    if (x.decision === 'proceed' && host === 'local' && (x.reasons_must_include || []).length === 0 && gate.reasons.length) problems.push(`proceed with unexpected reasons: ${gate.reasons.join('; ')}`);
    return { name: c.name, ok: !problems.length, detail: problems.length ? problems.join('; ') : `${gate.action} / ${provider}` };
  } catch (e) { return { name: c.name, ok: false, detail: e.message }; }
  finally { rmSync(tmp, { recursive: true, force: true }); }
}

export function runVerdictCase(c) {
  const tmp = mkdtempSync(join(tmpdir(), 'vf-eval-'));
  try {
    for (const cs of c.ledger.cases) for (const e of cs.evidence || []) if (e.path && !e.path.includes('..')) {
      mkdirSync(dirname(join(tmp, e.path)), { recursive: true }); writeFileSync(join(tmp, e.path), 'x');
    }
    const ledger = wj(tmp, 'ledger.json', c.ledger);
    const args = ['--ledger', ledger, '--run-dir', tmp, '--plan-rows', JSON.stringify(c.plan_rows || [])];
    if (c.wanted_provider) args.push('--wanted-provider', c.wanted_provider);
    if (c.used_provider) args.push('--used-provider', c.used_provider);
    const v = cli('verdict.mjs', args).out;
    const problems = [];
    if (v.rendered !== c.expected.rendered) problems.push(`rendered "${v.rendered}" != "${c.expected.rendered}"`);
    for (const [id, want] of Object.entries(c.expected.case_verdicts || {})) {
      const got = (v.cases.find((k) => k.id === id) || {}).verdict;
      if (got !== want) problems.push(`case ${id} ${got} != ${want}`);
    }
    for (const [i, ec] of (c.element_claims || []).entries()) {
      const pf = wj(tmp, `probes-${i}.json`, ec.probes);
      const r = cli('element-claim.mjs', ['--claim', ec.claim, '--target', JSON.stringify(ec.target), '--source-cite', ec.sourceCite, '--probes', pf]).out;
      if (r.ok !== ec.expect.ok) problems.push(`element-claim ok ${r.ok} != ${ec.expect.ok}`);
      if (ec.expect.missing && JSON.stringify(r.missing) !== JSON.stringify(ec.expect.missing)) problems.push(`element-claim missing ${JSON.stringify(r.missing)}`);
    }
    return { name: c.name, ok: !problems.length, detail: problems.length ? problems.join('; ') : v.rendered };
  } catch (e) { return { name: c.name, ok: false, detail: e.message }; }
  finally { rmSync(tmp, { recursive: true, force: true }); }
}

export function runAll() {
  return [
    ...load(join(here, 'cases')).map(runConfigCase),
    ...load(join(here, 'verdict-cases')).map(runVerdictCase),
  ];
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const json = process.argv.includes('--json');
  const results = runAll();
  const passed = results.filter((r) => r.ok).length;
  if (json) console.log(JSON.stringify({ passed, total: results.length, results }, null, 2));
  else {
    for (const r of results) console.log(`${r.ok ? 'ok' : 'FAIL'} ${r.name} — ${r.detail}`);
    console.log(`${passed}/${results.length}`);
  }
  process.exit(passed === results.length ? 0 : 1);
}
