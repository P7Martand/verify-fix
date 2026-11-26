// ledger.mjs - shape check + reader for <run-dir>/ledger.json (see ../knowledge/ledger.schema.md).
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export const KINDS = ['repro', 'plan_row', 'corner', 'setup'];
// m1: the id fixes the kind (one scheme everywhere): REPRO <-> repro, TP-nn <-> plan_row, CC-nn <-> corner, SETUP <-> setup
export const kindForId = (id) => (id === 'REPRO' ? 'repro' : id === 'SETUP' ? 'setup' : /^TP-\d+$/.test(id) ? 'plan_row' : /^CC-\d+$/.test(id) ? 'corner' : null);
const isStr = (x) => typeof x === 'string' && x.trim() !== '';
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
// An evidence entry counts only with a kind and a non-empty path or value string.
// Claim target: non-empty string (= testId) or {testId?, text?, css?} with at least one non-empty.
export const targetOk = (t) => isStr(t) || (isObj(t) && ['testId', 'text', 'css'].some((k) => isStr(t[k])));
export const evidenceOk = (e) => isObj(e) && isStr(e.kind) && (isStr(e.path) || isStr(e.value));

export function validateLedger(obj) {
  const errors = [];
  if (!isObj(obj)) return { errors: ['ledger: not an object'] };
  if (!isStr(obj.gid)) errors.push('gid: required string');
  if (!Array.isArray(obj.cases)) return { errors: [...errors, 'cases: required array'] };
  const seen = new Set();
  obj.cases.forEach((c, i) => {
    const at = `cases[${i}]`;
    if (!isObj(c)) return errors.push(`${at}: not an object`);
    if (!isStr(c.id)) errors.push(`${at}.id: required string`);
    else if (seen.has(c.id)) errors.push(`${at}.id: duplicate ${c.id}`);
    else seen.add(c.id);
    if (!KINDS.includes(c.kind)) errors.push(`${at}.kind: must be ${KINDS.join('|')}`);
    else if (isStr(c.id)) {
      const want = kindForId(c.id);
      if (want === null) errors.push(`${at}.id ${c.id} must be REPRO | TP-nn | CC-nn | SETUP`);
      else if (want !== c.kind) errors.push(`${at}.kind ${c.kind} does not match id ${c.id} (expected ${want})`);
    }
    if (!Array.isArray(c.testplan_rows) || !c.testplan_rows.every(isStr)) errors.push(`${at}.testplan_rows: array of strings`);
    else if (c.kind === 'repro' && c.testplan_rows.length) errors.push(`${at}.testplan_rows: repro covers no plan row (the TP case sets same_run_as: "${c.id}")`);
    if (!Array.isArray(c.steps)) errors.push(`${at}.steps: array`);
    if (!Array.isArray(c.claims)) errors.push(`${at}.claims: array`);
    else c.claims.forEach((cl, j) => {
      if (!isObj(cl) || !isStr(cl.claim)) errors.push(`${at}.claims[${j}].claim: required string`);
      else if (!targetOk(cl.target)) errors.push(`${at}.claims[${j}].target: non-empty string or {testId,text,css}`);
      else if (cl.probes !== undefined && !Array.isArray(cl.probes)) errors.push(`${at}.claims[${j}].probes: array`);
    });
    if (!Array.isArray(c.evidence)) errors.push(`${at}.evidence: array`);
    else c.evidence.forEach((e, j) => {
      if (!isObj(e) || !isStr(e.kind)) errors.push(`${at}.evidence[${j}].kind: required string`);
      else if (!evidenceOk(e)) errors.push(`${at}.evidence[${j}]: needs non-empty path or value`);
    });
    if (c.result !== undefined) {
      if (!isObj(c.result) || !['pass', 'fail'].includes(c.result.outcome)) errors.push(`${at}.result.outcome: pass|fail`);
    }
    for (const k of ['blocked_needs', 'skipped_reason', 'bug_gid'])
      if (c[k] !== undefined && !isStr(c[k])) errors.push(`${at}.${k}: non-empty string`);
  });
  if (obj.cases.filter((c) => c?.kind === 'repro').length > 1) errors.push('cases: more than one repro case');
  // same_run_as: this case is the same interaction as another case; it reuses that run's evidence (one level, no chains)
  const byId = new Map(obj.cases.filter(isObj).map((c) => [c.id, c]));
  obj.cases.forEach((c, i) => {
    if (!isObj(c) || c.same_run_as === undefined) return;
    const at = `cases[${i}].same_run_as`;
    if (!isStr(c.same_run_as)) errors.push(`${at}: non-empty string`);
    else if (c.same_run_as === c.id) errors.push(`${at}: cannot reference itself`);
    else if (!byId.has(c.same_run_as)) errors.push(`${at}: no case ${c.same_run_as}`);
    else if (byId.get(c.same_run_as).same_run_as !== undefined) errors.push(`${at}: ${c.same_run_as} itself has same_run_as`);
  });
  return { errors };
}

export function readLedger(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

// Run annotations: <gid dir>/annotations.json = {"<case id>": {bug_gid?, blocked_needs?, skipped_reason?}}.
// Written only by `run-init.mjs annotate`; applied over ledger.json by verdict.mjs and build-ledger.mjs (annotation wins),
// so a rebuilt ledger never loses a filed bug.
export const ANNOTATION_KEYS = ['bug_gid', 'blocked_needs', 'skipped_reason'];
export function validateAnnotations(ann, ledger) {
  if (!isObj(ann)) return ['annotations.json: not an object'];
  const ids = new Set((ledger?.cases ?? []).filter(isObj).map((c) => c.id));
  const errors = [];
  for (const [id, a] of Object.entries(ann)) {
    if (!ids.has(id)) errors.push(`annotations.json: no case ${id} in the ledger`);
    if (!isObj(a) || !Object.keys(a).length) { errors.push(`annotations.json.${id}: non-empty object`); continue; }
    for (const [k, v] of Object.entries(a)) {
      if (!ANNOTATION_KEYS.includes(k)) errors.push(`annotations.json.${id}.${k}: unknown key (allowed: ${ANNOTATION_KEYS.join(', ')})`);
      else if (!isStr(v)) errors.push(`annotations.json.${id}.${k}: non-empty string`);
    }
  }
  return errors;
}
export function applyAnnotations(ledger, ann = {}) {
  if (!ledger || !Array.isArray(ledger.cases)) return ledger;
  return { ...ledger, cases: ledger.cases.map((c) => (isObj(c) && isObj(ann[c.id]) ? { ...c, ...ann[c.id] } : c)) };
}
export function readAnnotations(dir) {
  const p = join(dir, 'annotations.json');
  return existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null;
}

const USAGE = 'usage: node ledger.mjs --ledger <file>\n';
export function cli(argv) {
  let file = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ledger' && i + 1 < argv.length) file = argv[++i];
    else { process.stderr.write(USAGE); return 2; }
  }
  if (file === null) { process.stderr.write(USAGE); return 2; }
  let obj;
  try { obj = readLedger(file); } catch (e) { process.stdout.write(JSON.stringify({ errors: [`cannot read ledger: ${e.message}`] }) + '\n'); return 1; }
  const r = validateLedger(obj);
  process.stdout.write(JSON.stringify(r) + '\n');
  return r.errors.length ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(cli(process.argv.slice(2)));
