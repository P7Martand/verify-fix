// Run bookkeeping the skills used to compose by hand: run dirs, preflight partials, existence, picked defaults,
// login alias reconciliation, environment preconditions, preflight.json, and the RR/ACTIVE stop-gate marker.
import { mkdirSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { KEYS } from './resolve-config.mjs';
import { gateDecision } from './gate.mjs';
import { ANNOTATION_KEYS } from './ledger.mjs';

const USAGE = `usage: run-init.mjs <subcommand> ...
  init --gid <gid>... [--root <dir>] [--runid <id>]   create RR/<gid>/, print {runid, rr, dirs}
  partials --run-dir <d> --user <json|file> --ticket <json|file>   write pf-user.json + pf-ticket.json
  existence --run-dir <d> --set key=value... | --dry-run [--set connection=unchecked]   merge into existence.json
                                                       (exists|missing|will_create|unchecked; --dry-run: all 9 table keys unchecked)
  picked --run-dir <d> --set key=value... [--rule key=text...]   write picked.json
  login --run-dir <d> --live <email>                   reconcile the requested login with the signed-in email
  preconditions --run-dir <d>                          validate preconditions.json, print {errors, blocked, block}
  active --rr <RR> --gid <gid>... [--dry-run]          write RR/ACTIVE
  preflight --run-dir <d> [--dry-run]                  write preflight.json from resolved/existence/picked/preconditions/queries + gate
  annotate --run-dir <d> --case <id> [--bug-gid g] [--blocked-needs t] [--skipped-reason t]
                                                       merge a run annotation into annotations.json (never edit ledger.json)
  done --rr <RR>                                       remove RR/ACTIVE, the run's last step (refuses while a gid lacks
                                                       preflight.json, ledger.json, ticket-verdict.json, REPORT.md, or
                                                       REPORT.md's **Verdict:** line differs from ticket-verdict.json rendered)`;

export const EXISTENCE_KEYS = ['env', 'login', 'team', 'provider', 'fabric', 'project', 'pipeline', 'version', 'browser', 'connection'];
export const EXISTENCE_VALUES = ['exists', 'missing', 'will_create', 'unchecked'];
// the rows of the preflight table (connection is the optional 10th, file-source tickets only)
export const TABLE_KEYS = EXISTENCE_KEYS.filter((k) => k !== 'connection');
const PICKABLE = ['team', 'fabric', 'project', 'pipeline'];
const PRE_RESULTS = ['verified', 'unverified', 'not_met'];
// precondition kinds + name templates (N2). account_access and test_data names are free text.
export const PRE_KINDS = {
  fix_deployed: [/^\S+#\d+ on \S/, '<repo>#<pr> on <service>'],
  env_flag: [/^[A-Za-z_][\w.]*=\S* on \S/, '<ENV_VAR>=<value> on <service>'],
  test_data: [/^\S/, '<what>'],
  connection: [/^\S+ on \S/, '<kind> on <fabric>'],
  account_access: [/^\S/, '<what>'],
};

class UsageError extends Error {}
const fail = (m) => { throw new UsageError(m); };

// --flag value pairs; repeated flags collect into arrays; boolean flags listed in `bools`.
export function parseFlags(argv, allowed, bools = []) {
  const a = {};
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith('--')) fail(`unexpected argument: ${t}`);
    const name = t.slice(2);
    if (![...allowed, ...bools].includes(name)) fail(`unknown argument: ${t}`);
    if (bools.includes(name)) { a[name] = true; continue; }
    const v = argv[i + 1];
    if (v === undefined || v.startsWith('--')) fail(`flag --${name} needs a value`);
    (a[name] = a[name] || []).push(v);
    i++;
  }
  return a;
}
const one = (a, k, required = true) => {
  if (!a[k]) { if (required) fail(`--${k} is required`); return undefined; }
  if (a[k].length > 1) fail(`--${k} given more than once`);
  return a[k][0];
};
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const writeJson = (p, o) => writeFileSync(p, JSON.stringify(o, null, 2) + '\n');
const jsonArg = (s, name) => {
  const text = s.trim().startsWith('{') || s.trim().startsWith('[') ? s : readFileSync(s, 'utf8');
  try { return JSON.parse(text); } catch (e) { return fail(`--${name} is not valid JSON: ${e.message}`); }
};
const pairs = (list, name) => (list || []).map((s) => {
  const i = s.indexOf('=');
  if (i <= 0) fail(`--${name} needs key=value, got: ${s}`);
  return [s.slice(0, i), s.slice(i + 1)];
});
const gidOk = (g) => /^\d+$/.test(g) || fail(`bad gid: ${g} (digits only)`);
const stamp = (d = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

// Project root, one rule shared with <plugin_root>/hooks/verify_fix_stop_gate.py: CLAUDE_PROJECT_DIR if set (hooks), else
// `git rev-parse --show-toplevel` from cwd (the Bash tool has no CLAUDE_PROJECT_DIR), else cwd.
export function projectRoot({ env = process.env, cwd = process.cwd() } = {}) {
  if (env.CLAUDE_PROJECT_DIR) return env.CLAUDE_PROJECT_DIR;
  try {
    const top = execFileSync('git', ['-C', cwd, 'rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2000 }).trim();
    if (top) return top;
  } catch { /* not a git checkout, or git missing: cwd */ }
  return cwd;
}

function init(a) {
  const gids = a.gid || fail('--gid is required');
  gids.forEach(gidOk);
  const root = one(a, 'root', false) || join(projectRoot(), '.verify-fix-runs');
  const runid = one(a, 'runid', false) || stamp();
  const rr = join(resolve(root), runid);
  const dirs = gids.map((g) => { const d = join(rr, g); mkdirSync(d, { recursive: true }); return d; });
  return { runid, rr, dirs };
}

export function cleanPartial(obj, name) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) fail(`--${name} must be a JSON object`);
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (!KEYS.includes(k)) fail(`unknown key in --${name}: ${k} (allowed: ${KEYS.join(', ')})`);
    if (v === null || v === undefined || v === '') continue;
    if (typeof v !== 'string') fail(`value of ${name === 'user' ? 'user' : 'ticket'}.${k} must be a string`);
    out[k] = v;
  }
  return out;
}

function partials(a) {
  const d = one(a, 'run-dir');
  const user = cleanPartial(jsonArg(one(a, 'user'), 'user'), 'user');
  const ticket = cleanPartial(jsonArg(one(a, 'ticket'), 'ticket'), 'ticket');
  mkdirSync(d, { recursive: true });
  writeJson(join(d, 'pf-user.json'), user);
  writeJson(join(d, 'pf-ticket.json'), ticket);
  return { files: [join(d, 'pf-user.json'), join(d, 'pf-ticket.json')], user, ticket };
}

function existence(a) {
  const d = one(a, 'run-dir');
  const dry = !!a['dry-run'];
  const set = [...(dry ? TABLE_KEYS.map((k) => [k, 'unchecked']) : []), ...pairs(a.set || (dry ? [] : fail('--set is required')), 'set')];
  // dry run: no browser call, so every key is unchecked — no exception (not even will_create for a null project/pipeline)
  if (dry) for (const [k, v] of set) if (v !== 'unchecked') fail(`--dry-run: every key is unchecked (got ${k}=${v})`);
  for (const [k, v] of set) {
    if (!EXISTENCE_KEYS.includes(k)) fail(`unknown existence key: ${k} (allowed: ${EXISTENCE_KEYS.join(', ')})`);
    if (!EXISTENCE_VALUES.includes(v)) fail(`invalid existence value for ${k}: ${v} (allowed: ${EXISTENCE_VALUES.join(', ')})`);
  }
  const p = join(d, 'existence.json');
  const cur = existsSync(p) ? readJson(p) : {};
  for (const [k, v] of set) cur[k] = v;
  mkdirSync(d, { recursive: true });
  writeJson(p, cur);
  return cur;
}

function picked(a) {
  const d = one(a, 'run-dir');
  const set = pairs(a.set || fail('--set is required'), 'set');
  const rules = Object.fromEntries(pairs(a.rule, 'rule'));
  const p = join(d, 'picked.json');
  const cur = existsSync(p) ? readJson(p) : {};
  for (const [k, v] of set) {
    if (!PICKABLE.includes(k)) fail(`unknown picked key: ${k} (allowed: ${PICKABLE.join(', ')})`);
    if (!v) fail(`empty picked value for ${k}`);
    cur[k] = { value: v, rule: rules[k] ?? null };
  }
  mkdirSync(d, { recursive: true });
  writeJson(p, cur);
  return cur;
}

// requested login: an email (has @) matches case-insensitively; an alias (no @) matches when the live
// email's local part contains it (e.g. "+test").
export function matchLogin(wanted, live) {
  if (!wanted) return 'none';
  const w = wanted.toLowerCase(), l = live.toLowerCase();
  if (w.includes('@')) return w === l ? 'match' : 'conflict';
  return l.split('@')[0].includes(w) ? 'alias_match' : 'conflict';
}

function login(a) {
  const d = one(a, 'run-dir');
  const live = one(a, 'live');
  const files = { you: join(d, 'pf-user.json'), ticket: join(d, 'pf-ticket.json') };
  const parts = Object.fromEntries(Object.entries(files).map(([s, p]) => [s, existsSync(p) ? readJson(p) : {}]));
  const source = parts.you.login ? 'you' : parts.ticket.login ? 'ticket' : null;
  const wanted = source ? parts[source].login : null;
  const status = matchLogin(wanted, live);
  const rp = join(d, 'resolved.json');
  const r = existsSync(rp) ? readJson(rp) : null;
  const fields = r && (r.resolved || r).fields;
  if (status === 'alias_match') {
    parts[source].login = live;
    writeJson(files[source], parts[source]);
    if (fields && fields.login) fields.login.value = live;
  }
  if (status === 'conflict' && fields) {
    fields.login = { ...(fields.login || { value: wanted, source }), conflict: { source: 'signed-in', value: live } };
  }
  if (r && (status === 'alias_match' || status === 'conflict')) writeJson(rp, r);
  const out = { status, wanted, live };
  if (source) out.source = source;
  return out;
}

export function checkPreconditions(list) {
  const errors = [];
  const blocked = {};
  const names = new Set();
  if (!Array.isArray(list)) return { errors: ['preconditions.json must be an array'], blocked, block: 'Preconditions\n(invalid)' };
  list.forEach((p, i) => {
    const at = `[${i}]`;
    if (!p || typeof p !== 'object') { errors.push(`${at} must be an object`); return; }
    if (typeof p.name !== 'string' || !p.name) errors.push(`${at}.name must be a non-empty string`);
    if (!Object.keys(PRE_KINDS).includes(p.kind)) errors.push(`${at}.kind must be one of ${Object.keys(PRE_KINDS).join(', ')}`);
    else if (typeof p.name === 'string' && p.name && !PRE_KINDS[p.kind][0].test(p.name)) errors.push(`${at}.name for ${p.kind} must be "${PRE_KINDS[p.kind][1]}", got: ${p.name}`);
    if (typeof p.name === 'string' && p.name) { if (names.has(p.name)) errors.push(`${at}.name duplicate: ${p.name} (one entry per distinct thing; a flag needed in two states is one entry with needed_states)`); names.add(p.name); }
    if (p.needed_states !== undefined && (!Array.isArray(p.needed_states) || p.needed_states.some((x) => typeof x !== 'string'))) errors.push(`${at}.needed_states must be an array of strings`);
    if (!Array.isArray(p.needed_by) || !p.needed_by.length || p.needed_by.some((c) => typeof c !== 'string')) errors.push(`${at}.needed_by must be a non-empty array of case ids`);
    if (typeof p.how_checked !== 'string' || !p.how_checked) errors.push(`${at}.how_checked must be a non-empty string`);
    if (!PRE_RESULTS.includes(p.result)) errors.push(`${at}.result must be one of ${PRE_RESULTS.join(', ')}`);
    if (typeof p.evidence !== 'string') errors.push(`${at}.evidence must be a string`);
    if (p.result !== 'verified' && Array.isArray(p.needed_by)) {
      for (const nb of p.needed_by) {
        const m = String(nb).match(/^(.*?)@(.+)$/); // "TP-03@on": a needed_states entry; the whole case is blocked
        const c = m ? m[1] : nb;
        blocked[c] = blocked[c] || `precondition ${p.result === 'not_met' ? 'not met' : 'unverified'}: ${p.name}${m ? ` (state ${m[2]}; whole case blocked)` : ''}`;
      }
    }
  });
  const rows = list.filter((p) => p && typeof p === 'object')
    .map((p) => `${String(p.name)}  ${String(p.result)}  ${Array.isArray(p.needed_by) ? p.needed_by.join(',') : ''}  ${p.how_checked || ''}`);
  return { errors, blocked, block: `Preconditions\n${rows.length ? rows.join('\n') : '(none)'}` };
}

function preconditions(a) {
  const p = join(one(a, 'run-dir'), 'preconditions.json');
  if (!existsSync(p)) return checkPreconditions([]);
  return checkPreconditions(readJson(p));
}

function preflight(a) {
  const d = one(a, 'run-dir');
  const dry = !!a['dry-run'];
  const opt = (f, dflt) => (existsSync(join(d, f)) ? readJson(join(d, f)) : dflt);
  if (!existsSync(join(d, 'resolved.json'))) fail(`no ${join(d, 'resolved.json')}: run resolve-config.mjs first (preflight step 2)`);
  const r = readJson(join(d, 'resolved.json'));
  const resolved = r.resolved || r;
  const existence = opt('existence.json', {});
  if (dry) for (const [k, v] of Object.entries(existence)) if (v !== 'unchecked') fail(`--dry-run: existence ${k} is ${v}; every key must be unchecked`);
  const preconditions = opt('preconditions.json', []);
  const pc = checkPreconditions(preconditions);
  const out = {
    resolved, existence, picked: opt('picked.json', {}), preconditions,
    decision: gateDecision(resolved, existence, resolved.host || 'local'),
    checked_at: new Date().toISOString(), queries: opt('queries.json', []), dry_run: dry,
  };
  writeJson(join(d, 'preflight.json'), out);
  return { file: join(d, 'preflight.json'), decision: out.decision, precondition_errors: pc.errors, ...(pc.errors.length ? { exit: 1 } : {}) };
}

// I7: only gids whose preflight.json exists and does not stop/block (a dry run takes any decision)
function active(a) {
  const rr = one(a, 'rr');
  const gids = a.gid || fail('--gid is required');
  gids.forEach(gidOk);
  for (const g of gids) {
    const pf = join(rr, g, 'preflight.json');
    if (!existsSync(pf)) fail(`${g}: no preflight.json (${pf}); run preflight first`);
    let action;
    try { action = readJson(pf)?.decision?.action; } catch (e) { fail(`${g}: preflight.json unreadable: ${e.message}`); }
    if (!a['dry-run'] && (action === 'stop' || action === 'block')) fail(`${g}: preflight decision is ${action}; leave it out of ACTIVE (reported blocked)`);
  }
  const sid = process.env.CLAUDE_CODE_SESSION_ID || '';
  const marker = { session_id: sid, started_at: new Date().toISOString(), gids, dry_run: !!a['dry-run'] };
  mkdirSync(rr, { recursive: true });
  writeJson(join(rr, 'ACTIVE'), marker);
  return { file: join(rr, 'ACTIVE'), ...marker, stop_gate_inactive: sid === '' };
}

// C2: bug_gid / blocked_needs / skipped_reason go to <run-dir>/annotations.json, never into ledger.json by hand.
function annotate(a) {
  const d = one(a, 'run-dir');
  const id = one(a, 'case');
  const flag = { bug_gid: 'bug-gid', blocked_needs: 'blocked-needs', skipped_reason: 'skipped-reason' };
  const set = {};
  for (const k of ANNOTATION_KEYS) {
    const v = one(a, flag[k], false);
    if (v !== undefined) { if (!v.trim()) fail(`--${flag[k]} must be non-empty`); set[k] = v; }
  }
  if (!Object.keys(set).length) fail('annotate needs --bug-gid, --blocked-needs or --skipped-reason');
  const lp = join(d, 'ledger.json');
  if (!existsSync(lp)) fail(`no ${lp}: annotate a case of an existing ledger`);
  const ledger = readJson(lp);
  if (!(ledger.cases || []).some((c) => c && c.id === id)) fail(`no case ${id} in ${lp}`);
  const p = join(d, 'annotations.json');
  const cur = existsSync(p) ? readJson(p) : {};
  cur[id] = { ...(cur[id] || {}), ...set };
  writeJson(p, cur);
  return { file: p, case: id, annotation: cur[id] };
}

export const REQUIRED = ['preflight.json', 'ledger.json', 'ticket-verdict.json', 'REPORT.md'];
// REPORT.md must show exactly the computed verdict: every `**Verdict:** <x>` line == ticket-verdict.json rendered.
export function verdictLineProblem(report, rendered) {
  const lines = [...report.matchAll(/^\s*(?:[-*]\s+)?\*\*Verdict:\*\*[ \t]*(.*?)[ \t]*$/gm)].map((m) => m[1]);
  if (!lines.length) return 'no **Verdict:** line in REPORT.md';
  const bad = lines.find((x) => x !== rendered);
  return bad === undefined ? null : `REPORT.md Verdict "${bad}" != ticket-verdict.json rendered "${rendered}"`;
}

function done(a) {
  const rr = one(a, 'rr');
  const p = join(rr, 'ACTIVE');
  if (!existsSync(p)) return { removed: false, missing: [] };
  const m = readJson(p);
  const missing = [], mismatch = [];
  if (!m.dry_run && !existsSync(join(rr, 'BLOCKED.md'))) {
    for (const g of m.gids || []) {
      for (const f of REQUIRED) if (!existsSync(join(rr, g, f))) missing.push(`${g}/${f}`);
      if (!existsSync(join(rr, g, 'ticket-verdict.json')) || !existsSync(join(rr, g, 'REPORT.md'))) continue;
      let rendered;
      try { rendered = readJson(join(rr, g, 'ticket-verdict.json')).rendered; } catch { rendered = undefined; }
      if (typeof rendered !== 'string' || !rendered) { mismatch.push(`${g}: ticket-verdict.json has no rendered verdict`); continue; }
      const why = verdictLineProblem(readFileSync(join(rr, g, 'REPORT.md'), 'utf8'), rendered);
      if (why) mismatch.push(`${g}: ${why}`);
    }
  }
  if (missing.length || mismatch.length) return { removed: false, missing, ...(mismatch.length ? { mismatch } : {}), exit: 1 };
  rmSync(p, { force: true });
  return { removed: true, missing };
}

const SUBS = {
  init: [init, ['gid', 'root', 'runid']],
  partials: [partials, ['run-dir', 'user', 'ticket']],
  existence: [existence, ['run-dir', 'set'], ['dry-run']],
  picked: [picked, ['run-dir', 'set', 'rule']],
  login: [login, ['run-dir', 'live']],
  preconditions: [preconditions, ['run-dir']],
  active: [active, ['rr', 'gid'], ['dry-run']],
  preflight: [preflight, ['run-dir'], ['dry-run']],
  annotate: [annotate, ['run-dir', 'case', 'bug-gid', 'blocked-needs', 'skipped-reason']],
  done: [done, ['rr']],
};

function cli([sub, ...rest]) {
  const spec = SUBS[sub];
  if (!spec) { console.error(`${sub ? `unknown subcommand: ${sub}\n` : ''}${USAGE}`); process.exit(2); }
  let out;
  try {
    out = spec[0](parseFlags(rest, spec[1], spec[2] || []));
  } catch (e) {
    console.error(`${e.message}\n${USAGE}`);
    process.exit(2);
  }
  const { exit, ...print } = out;
  console.log(JSON.stringify(print));
  if (exit) process.exit(exit);
  if (sub === 'preconditions' && out.errors.length) process.exit(1);
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) cli(process.argv.slice(2));
