// build-ledger.mjs - build <run-dir>/ledger.json from headless driver verdicts (verdict.json per case dir).
// <run-dir> = RR/<gid>; sibling case dirs live under RR. Exact repro REPRO -> repro, CC-nn -> corner, SETUP -> setup, TP-nn -> plan_row;
// same_run_as -> same_run_as; blocked_needs (precondition) verbatim; unexecutable or missing cases -> blocked_needs.
// RR/<gid>/annotations.json (run-init.mjs annotate: bug_gid / blocked_needs / skipped_reason) is applied last and wins,
// so a re-run never erases a filed bug.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fromDriverVerdict } from './verdict.mjs';
import { validateLedger, readAnnotations, validateAnnotations, applyAnnotations, kindForId } from './ledger.mjs';

// unknown ids fall back to plan_row; validateLedger then reports the id (m1)
const kindOf = (id) => kindForId(id) ?? 'plan_row';

export function buildLedger({ runDir, gid, casePlan }) {
  const rr = dirname(resolve(runDir));
  const cpf = casePlan ?? join(runDir, 'case-plan.json');
  const planned = existsSync(cpf) ? JSON.parse(readFileSync(cpf, 'utf8')).cases : [{ case_id: 'REPRO', covers: [], dir: gid }];
  const cases = planned.map((pc) => {
    const d = pc.dir || `${gid}__${pc.case_id}`;
    const vf = join(rr, d, 'verdict.json');
    const base = { id: pc.case_id, kind: kindOf(pc.case_id), testplan_rows: pc.covers || [], steps: [], claims: [], evidence: [] };
    // stepless forms (validate-plan.mjs needs `unexecutable` on each): same run as another case; precondition-blocked; tooling
    if (typeof pc.same_run_as === 'string' && pc.same_run_as) return { ...base, same_run_as: pc.same_run_as };
    if (typeof pc.blocked_needs === 'string' && pc.blocked_needs) return { ...base, blocked_needs: pc.blocked_needs };
    if (pc.unexecutable) return { ...base, blocked_needs: `unexecutable: ${pc.unexecutable}` };
    if (!existsSync(vf)) return { ...base, blocked_needs: 'missing: no verdict.json' };
    const c = fromDriverVerdict({ ...JSON.parse(readFileSync(vf, 'utf8')), case_id: pc.case_id, kind: base.kind, testplan_rows: base.testplan_rows });
    c.evidence = c.evidence.map((e) => (e.path ? { ...e, path: `${d}/${e.path}` } : e));
    return c;
  });
  const ledger = { gid, cases };
  const ann = readAnnotations(runDir);
  if (ann === null) return ledger;
  const bad = validateAnnotations(ann, ledger);
  if (bad.length) throw new Error(bad.join('; '));
  return applyAnnotations(ledger, ann);
}

const USAGE = 'usage: node build-ledger.mjs --run-dir <RR/gid> --gid <gid> [--case-plan <file>]\n';
export function cli(argv) {
  const o = {};
  const flags = { '--run-dir': 'runDir', '--gid': 'gid', '--case-plan': 'casePlan' };
  for (let i = 0; i < argv.length; i++) {
    if (flags[argv[i]] && i + 1 < argv.length) o[flags[argv[i]]] = argv[++i];
    else { process.stderr.write(USAGE); return 2; }
  }
  if (!o.runDir || !o.gid) { process.stderr.write(USAGE); return 2; }
  let ledger;
  try { ledger = buildLedger(o); } catch (e) { process.stderr.write(`${e.message}\n${USAGE}`); return 2; }
  writeFileSync(join(o.runDir, 'ledger.json'), JSON.stringify(ledger, null, 2) + '\n');
  const { errors } = validateLedger(ledger);
  process.stdout.write(JSON.stringify({ cases: ledger.cases.length, errors }) + '\n');
  return errors.length ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(cli(process.argv.slice(2)));
