import { checkPreconditions, projectRoot } from './run-init.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const CLI = join(dirname(fileURLToPath(import.meta.url)), 'run-init.mjs');
const run = (args, env = {}) => spawnSync('node', [CLI, ...args], { encoding: 'utf8', env: { ...process.env, ...env } });
const tmp = () => mkdtempSync(join(tmpdir(), 'run-init-'));
const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));

test('no subcommand / unknown subcommand -> usage, exit 2', () => {
  assert.equal(run([]).status, 2);
  const r = run(['bogus']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage: run-init\.mjs/);
});

test('init creates RR/<gid>/ for each gid and prints {runid, rr, dirs}', () => {
  const root = tmp();
  const r = run(['init', '--gid', '111', '--gid', '222', '--root', root, '--runid', '20261126-101500']);
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.equal(o.runid, '20261126-101500');
  assert.equal(o.rr, join(root, '20261126-101500'));
  assert.deepEqual(o.dirs, [join(o.rr, '111'), join(o.rr, '222')]);
  assert.ok(existsSync(join(o.rr, '111')) && existsSync(join(o.rr, '222')));
});

test('init without --runid uses YYYYMMDD-HHMMSS; without --root uses CLAUDE_PROJECT_DIR/.verify-fix-runs', () => {
  const proj = tmp();
  const r = run(['init', '--gid', '333'], { CLAUDE_PROJECT_DIR: proj });
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.match(o.runid, /^\d{8}-\d{6}$/);
  assert.equal(o.rr, join(proj, '.verify-fix-runs', o.runid));
});

test('init rejects a non-numeric gid', () => {
  const r = run(['init', '--gid', '../x', '--root', tmp()]);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /bad gid/);
});

test('partials writes pf-user.json and pf-ticket.json, drops null/empty values', () => {
  const d = tmp();
  const r = run(['partials', '--run-dir', d, '--user', '{"login":"+test","project":null}', '--ticket', '{"provider":"snowflake","version":"4.2.14","pipeline":""}']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readJson(join(d, 'pf-user.json')), { login: '+test' });
  assert.deepEqual(readJson(join(d, 'pf-ticket.json')), { provider: 'snowflake', version: '4.2.14' });
});

test('partials accepts a file path and empty objects', () => {
  const d = tmp();
  writeFileSync(join(d, 'in.json'), '{"env":"https://staging.cloud.prophecy.io"}');
  const r = run(['partials', '--run-dir', d, '--user', join(d, 'in.json'), '--ticket', '{}']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readJson(join(d, 'pf-user.json')), { env: 'https://staging.cloud.prophecy.io' });
  assert.deepEqual(readJson(join(d, 'pf-ticket.json')), {});
});

test('partials rejects an unknown key and a non-string value', () => {
  const d = tmp();
  let r = run(['partials', '--run-dir', d, '--user', '{"connection":"s3"}', '--ticket', '{}']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown key in --user: connection/);
  r = run(['partials', '--run-dir', d, '--user', '{}', '--ticket', '{"project":{"id":1}}']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /value of ticket\.project must be a string/);
  assert.equal(existsSync(join(d, 'pf-user.json')), false);
});

test('existence writes only the four literals, merges with an existing file', () => {
  const d = tmp();
  let r = run(['existence', '--run-dir', d, '--set', 'env=exists', '--set', 'login=exists', '--set', 'pipeline=will_create']);
  assert.equal(r.status, 0, r.stderr);
  r = run(['existence', '--run-dir', d, '--set', 'version=missing', '--set', 'browser=exists', '--set', 'connection=unchecked']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readJson(join(d, 'existence.json')),
    { env: 'exists', login: 'exists', pipeline: 'will_create', version: 'missing', browser: 'exists', connection: 'unchecked' });
});

test('existence rejects a bad literal or key', () => {
  const d = tmp();
  let r = run(['existence', '--run-dir', d, '--set', 'fabric=Missing']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /invalid existence value for fabric: Missing/);
  r = run(['existence', '--run-dir', d, '--set', 'mode=exists']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown existence key: mode/);
  r = run(['existence', '--run-dir', d, '--set', 'fabric']);
  assert.equal(r.status, 2);
});

test('picked writes picked.json {key:{value, rule}}', () => {
  const d = tmp();
  const r = run(['picked', '--run-dir', d, '--set', 'fabric=sf_fab', '--rule', 'fabric=personal team', '--set', 'team=alice_team']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readJson(join(d, 'picked.json')),
    { fabric: { value: 'sf_fab', rule: 'personal team' }, team: { value: 'alice_team', rule: null } });
  const bad = run(['picked', '--run-dir', d, '--set', 'browser=x']);
  assert.equal(bad.status, 2);
});

const pre = (d, user, ticket) => {
  writeFileSync(join(d, 'pf-user.json'), JSON.stringify(user));
  writeFileSync(join(d, 'pf-ticket.json'), JSON.stringify(ticket));
  writeFileSync(join(d, 'resolved.json'), JSON.stringify({ resolved: { fields: { login: { value: user.login ?? ticket.login ?? null, source: user.login ? 'you' : 'ticket' } }, host: 'local' }, table: '' }));
};

test('login alias match rewrites pf-user.json login to the live email', () => {
  const d = tmp();
  pre(d, { login: '+test' }, {});
  const r = run(['login', '--run-dir', d, '--live', 'qa+test@example.test']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { status: 'alias_match', wanted: '+test', live: 'qa+test@example.test', source: 'you' });
  assert.equal(readJson(join(d, 'pf-user.json')).login, 'qa+test@example.test');
  assert.equal(readJson(join(d, 'resolved.json')).resolved.fields.login.value, 'qa+test@example.test');
});

test('login exact email match (case-insensitive) -> match, nothing rewritten', () => {
  const d = tmp();
  pre(d, {}, { login: 'User@Example.test' });
  const r = run(['login', '--run-dir', d, '--live', 'user@example.test']);
  assert.equal(JSON.parse(r.stdout).status, 'match');
  assert.equal(readJson(join(d, 'pf-ticket.json')).login, 'User@Example.test');
});

test('login mismatch -> conflict recorded in resolved.json for the gate', () => {
  const d = tmp();
  pre(d, { login: '+test' }, {});
  const r = run(['login', '--run-dir', d, '--live', 'other@example.test']);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(JSON.parse(r.stdout).status, 'conflict');
  assert.deepEqual(readJson(join(d, 'resolved.json')).resolved.fields.login.conflict, { source: 'signed-in', value: 'other@example.test' });
  assert.equal(readJson(join(d, 'pf-user.json')).login, '+test');
});

test('login with nothing requested -> none, live email written as the login', () => {
  const d = tmp();
  pre(d, {}, {});
  const r = run(['login', '--run-dir', d, '--live', 'qa@example.test']);
  assert.equal(JSON.parse(r.stdout).status, 'none');
});

test('preconditions validates shape and lists blocked cases + the print block', () => {
  const d = tmp();
  writeFileSync(join(d, 'preconditions.json'), JSON.stringify([
    { kind: 'env_flag', name: 'S3_ROLE=on on orchestrate', needed_by: ['REPRO', 'TP-01'], how_checked: 'team settings page', result: 'verified', evidence: 'toggle on' },
    { kind: 'fix_deployed', name: 'prophecy-orchestrate#2989 on orchestrator', needed_by: ['TP-02'], how_checked: '/release is app build only', result: 'unverified', evidence: 'no kubectl access' },
  ]));
  const r = run(['preconditions', '--run-dir', d]);
  assert.equal(r.status, 0, r.stderr);
  const o = JSON.parse(r.stdout);
  assert.deepEqual(o.errors, []);
  assert.deepEqual(o.blocked, { 'TP-02': 'precondition unverified: prophecy-orchestrate#2989 on orchestrator' });
  assert.match(o.block, /^Preconditions\n/);
  assert.match(o.block, /prophecy-orchestrate#2989 on orchestrator\s+unverified/);
});

test('preconditions: missing file -> empty; bad shape -> errors + exit 1', () => {
  const d = tmp();
  let o = JSON.parse(run(['preconditions', '--run-dir', d]).stdout);
  assert.deepEqual(o, { errors: [], blocked: {}, block: 'Preconditions\n(none)' });
  writeFileSync(join(d, 'preconditions.json'), JSON.stringify([{ name: 'x', needed_by: 'REPRO', result: 'ok' }]));
  const r = run(['preconditions', '--run-dir', d]);
  assert.equal(r.status, 1);
  o = JSON.parse(r.stdout);
  assert.ok(o.errors.length >= 2);
});

const pf = (rr, gid, action = 'proceed') => { mkdirSync(join(rr, gid), { recursive: true }); writeFileSync(join(rr, gid, 'preflight.json'), JSON.stringify({ decision: { action, reasons: [] } })); };
test('active writes RR/ACTIVE with session id, gids, dry_run', () => {
  const rr = tmp();
  pf(rr, '111'); pf(rr, '222');
  const r = run(['active', '--rr', rr, '--gid', '111', '--gid', '222', '--dry-run'], { CLAUDE_CODE_SESSION_ID: 'sess-1' });
  assert.equal(r.status, 0, r.stderr);
  const a = readJson(join(rr, 'ACTIVE'));
  assert.equal(a.session_id, 'sess-1');
  assert.deepEqual(a.gids, ['111', '222']);
  assert.equal(a.dry_run, true);
  assert.ok(!Number.isNaN(Date.parse(a.started_at)));
  assert.equal(JSON.parse(r.stdout).stop_gate_inactive, false);
});

test('active without a session id -> session_id "" and stop_gate_inactive true', () => {
  const rr = tmp();
  pf(rr, '111');
  const r = run(['active', '--rr', rr, '--gid', '111'], { CLAUDE_CODE_SESSION_ID: '' });
  assert.equal(readJson(join(rr, 'ACTIVE')).session_id, '');
  assert.equal(readJson(join(rr, 'ACTIVE')).dry_run, false);
  assert.equal(JSON.parse(r.stdout).stop_gate_inactive, true);
});

test('done refuses while a gid lacks preflight/ledger/ticket-verdict/REPORT, removes ACTIVE when complete', () => {
  const rr = tmp();
  mkdirSync(join(rr, '111'));
  writeFileSync(join(rr, '111', 'preflight.json'), JSON.stringify({ decision: { action: 'proceed', reasons: [] } }));
  run(['active', '--rr', rr, '--gid', '111']);
  let r = run(['done', '--rr', rr]);
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout).missing, ['111/ledger.json', '111/ticket-verdict.json', '111/REPORT.md']);
  assert.ok(existsSync(join(rr, 'ACTIVE')));
  writeFileSync(join(rr, '111', 'ledger.json'), '{}');
  writeFileSync(join(rr, '111', 'ticket-verdict.json'), JSON.stringify({ verdict: 'PASS', rendered: 'PASS (partial 1/2)' }));
  writeFileSync(join(rr, '111', 'REPORT.md'), '# r\n- **Verdict:** PASS (partial 1/2)\n- **Verdict basis:** x\n');
  r = run(['done', '--rr', rr]);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(existsSync(join(rr, 'ACTIVE')), false);
});

// C3: a run never ends without a computed verdict, and REPORT.md shows exactly that verdict
test('C3: done refuses when REPORT.md has no Verdict line or it differs from ticket-verdict.json rendered', () => {
  const rr = tmp();
  mkdirSync(join(rr, '111'));
  for (const f of ['preflight.json', 'ledger.json']) writeFileSync(join(rr, '111', f), JSON.stringify({ decision: { action: 'proceed' } }));
  writeFileSync(join(rr, '111', 'ticket-verdict.json'), JSON.stringify({ verdict: 'FAIL', rendered: 'FAIL' }));
  run(['active', '--rr', rr, '--gid', '111']);
  writeFileSync(join(rr, '111', 'REPORT.md'), '# r\n- **Verdict:** PASS\n');
  let r = run(['done', '--rr', rr]);
  assert.equal(r.status, 1);
  assert.deepEqual(JSON.parse(r.stdout).mismatch, ['111: REPORT.md Verdict "PASS" != ticket-verdict.json rendered "FAIL"']);
  assert.ok(existsSync(join(rr, 'ACTIVE')));
  writeFileSync(join(rr, '111', 'REPORT.md'), '# r\nno verdict line\n');
  r = run(['done', '--rr', rr]);
  assert.equal(r.status, 1);
  assert.match(JSON.parse(r.stdout).mismatch[0], /no \*\*Verdict:\*\* line/);
  writeFileSync(join(rr, '111', 'REPORT.md'), '# r\n- **Verdict:** FAIL\n');
  assert.equal(run(['done', '--rr', rr]).status, 0);
});

// C2: annotations.json, written only through run-init.mjs annotate
test('C2: annotate merges {bug_gid, blocked_needs, skipped_reason} per case into annotations.json', () => {
  const d = tmp();
  writeFileSync(join(d, 'ledger.json'), JSON.stringify({ gid: '1', cases: [{ id: 'REPRO' }, { id: 'TP-01' }] }));
  let r = run(['annotate', '--run-dir', d, '--case', 'TP-01', '--bug-gid', '42']);
  assert.equal(r.status, 0, r.stderr);
  r = run(['annotate', '--run-dir', d, '--case', 'TP-01', '--skipped-reason', 'user ok']);
  assert.equal(r.status, 0, r.stderr);
  r = run(['annotate', '--run-dir', d, '--case', 'REPRO', '--blocked-needs', 'second account']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(readJson(join(d, 'annotations.json')), { 'TP-01': { bug_gid: '42', skipped_reason: 'user ok' }, REPRO: { blocked_needs: 'second account' } });
  assert.deepEqual(JSON.parse(r.stdout).annotation, { blocked_needs: 'second account' });
});
test('C2: annotate refuses no field, an unknown case, or a missing ledger', () => {
  const d = tmp();
  assert.equal(run(['annotate', '--run-dir', d, '--case', 'TP-01', '--bug-gid', '1']).status, 2);
  writeFileSync(join(d, 'ledger.json'), JSON.stringify({ gid: '1', cases: [{ id: 'TP-01' }] }));
  assert.equal(run(['annotate', '--run-dir', d, '--case', 'TP-01']).status, 2);
  const r = run(['annotate', '--run-dir', d, '--case', 'TP-09', '--bug-gid', '1']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /no case TP-09 in/);
  assert.equal(existsSync(join(d, 'annotations.json')), false);
});

test('done removes ACTIVE regardless of files when RR/BLOCKED.md exists or dry_run', () => {
  const rr = tmp();
  pf(rr, '111');
  assert.equal(run(['active', '--rr', rr, '--gid', '111']).status, 0);
  writeFileSync(join(rr, 'BLOCKED.md'), 'blocked');
  assert.equal(run(['done', '--rr', rr]).status, 0);
  assert.equal(existsSync(join(rr, 'ACTIVE')), false);
  const rr2 = tmp();
  pf(rr2, '111', 'ask');
  assert.equal(run(['active', '--rr', rr2, '--gid', '111', '--dry-run']).status, 0);
  assert.equal(run(['done', '--rr', rr2]).status, 0);
  // no ACTIVE at all -> still exit 0
  assert.equal(run(['done', '--rr', rr2]).status, 0);
});

// M6/M8: dry-run existence + preflight.json assembled by a command, never by hand.
const TABLE9 = ['env', 'login', 'team', 'provider', 'fabric', 'project', 'pipeline', 'version', 'browser'];
const fld = (value, source) => ({ value, source });
const resolvedFile = (d) => writeFileSync(join(d, 'resolved.json'), JSON.stringify({ resolved: { fields: {
  env: fld('https://staging.example.test', 'you'), login: fld('+test', 'you'), team: fld('own', 'default'),
  provider: fld('prophecy_in_memory', 'ticket'), fabric: fld(null, 'default'), project: fld(null, 'default'),
  pipeline: fld(null, 'default'), version: fld('4.2.14.0', 'ticket'), browser: fld('chrome', 'you'),
  mode: fld('ticket', 'ticket'), testplan: fld('existing:inline', 'ticket') }, host: 'local' }, table: 'Env ...' }));

test('existence --dry-run sets every table key unchecked; a non-unchecked --set is refused', () => {
  const d = tmp();
  const r = run(['existence', '--run-dir', d, '--dry-run', '--set', 'connection=unchecked']);
  assert.equal(r.status, 0, r.stderr);
  const e = readJson(join(d, 'existence.json'));
  assert.deepEqual(Object.keys(e).sort(), [...TABLE9, 'connection'].sort());
  assert.ok(Object.values(e).every((v) => v === 'unchecked'));
  assert.equal(run(['existence', '--run-dir', d, '--dry-run', '--set', 'project=will_create']).status, 2);
  assert.equal(run(['existence', '--run-dir', tmp(), '--dry-run']).status, 0);
});

test('preflight assembles {resolved, existence, picked, preconditions, decision, checked_at, queries, dry_run}', () => {
  const d = tmp();
  resolvedFile(d);
  run(['existence', '--run-dir', d, '--dry-run']);
  writeFileSync(join(d, 'preconditions.json'), JSON.stringify([{ kind: 'test_data', name: 'x', needed_by: ['REPRO'], how_checked: 'dry run', result: 'unverified', evidence: 'none' }]));
  const r = run(['preflight', '--run-dir', d, '--dry-run']);
  assert.equal(r.status, 0, r.stderr);
  const p = readJson(join(d, 'preflight.json'));
  assert.deepEqual(Object.keys(p), ['resolved', 'existence', 'picked', 'preconditions', 'decision', 'checked_at', 'queries', 'dry_run']);
  assert.equal(p.resolved.fields.env.value, 'https://staging.example.test');
  assert.equal(p.resolved.table, undefined);
  assert.deepEqual([p.picked, p.queries, p.dry_run], [{}, [], true]);
  assert.equal(p.preconditions.length, 1);
  assert.equal(p.decision.action, 'ask');
  assert.ok(p.decision.reasons.includes('fabric not set and unchecked'));
  assert.match(p.checked_at, /^\d{4}-\d\d-\d\dT/);
  assert.deepEqual(JSON.parse(r.stdout).decision, p.decision);
});

test('preflight reads queries.json + picked.json; dry run refuses a checked key; resolved.json required', () => {
  const d = tmp();
  resolvedFile(d);
  run(['existence', '--run-dir', d, '--set', 'env=exists']);
  writeFileSync(join(d, 'queries.json'), JSON.stringify([{ name: 'whoami', source: 'prophecy-frontend:a.ts:1' }]));
  run(['picked', '--run-dir', d, '--set', 'fabric=f1']);
  const r = run(['preflight', '--run-dir', d]);
  assert.equal(r.status, 0, r.stderr);
  const p = readJson(join(d, 'preflight.json'));
  assert.deepEqual(p.queries, [{ name: 'whoami', source: 'prophecy-frontend:a.ts:1' }]);
  assert.equal(p.picked.fabric.value, 'f1');
  assert.equal(p.dry_run, false);
  assert.equal(run(['preflight', '--run-dir', d, '--dry-run']).status, 2);
  assert.equal(run(['preflight', '--run-dir', tmp()]).status, 2);
});

// N2: fixed kinds and name templates
const pcEntry = (o) => ({ kind: 'test_data', name: 'parquet with KMS key', needed_by: ['REPRO'], how_checked: 'c', result: 'verified', evidence: 'e', ...o });
const pcErrors = (list) => checkPreconditions(list).errors;
test('N2: kind is required and one of the five', () => {
  assert.deepEqual(pcErrors([pcEntry({})]), []);
  for (const kind of ['fix_deployed', 'env_flag', 'test_data', 'connection', 'account_access']) {
    const name = { fix_deployed: 'repo#1 on svc', env_flag: 'FLAG=on on svc', test_data: 'x', connection: 'S3 on fab', account_access: 'admin on team' }[kind];
    assert.deepEqual(pcErrors([pcEntry({ kind, name })]), [], kind);
  }
  assert.ok(pcErrors([pcEntry({ kind: undefined })]).some((e) => /kind/.test(e)));
  assert.ok(pcErrors([pcEntry({ kind: 'flag' })]).some((e) => /kind/.test(e)));
});
test('N2: name templates per kind', () => {
  assert.ok(pcErrors([pcEntry({ kind: 'fix_deployed', name: 'orchestrator has fix' })]).some((e) => /fix_deployed.*<repo>#<pr> on <service>/.test(e)));
  assert.ok(pcErrors([pcEntry({ kind: 'env_flag', name: 'flag X on' })]).some((e) => /env_flag.*<ENV_VAR>=<value> on <service>/.test(e)));
  assert.ok(pcErrors([pcEntry({ kind: 'connection', name: 'S3' })]).some((e) => /connection.*<kind> on <fabric>/.test(e)));
});
test('N2: one entry per distinct thing; needed_states is a string array', () => {
  assert.ok(pcErrors([pcEntry({}), pcEntry({ needed_by: ['TP-01'] })]).some((e) => /duplicate/.test(e)));
  assert.deepEqual(pcErrors([pcEntry({ kind: 'env_flag', name: 'S3_ROLE=on on orchestrate', needed_states: ['on', 'off'] })]), []);
  assert.ok(pcErrors([pcEntry({ needed_states: 'on' })]).some((e) => /needed_states/.test(e)));
});

// I7: ACTIVE only for gids whose preflight proceeds (or a dry run)
test('I7: active refuses a gid without preflight.json or whose decision is stop/block; dry run any decision', () => {
  const rr = tmp();
  let r = run(['active', '--rr', rr, '--gid', '111']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /111: no preflight\.json/);
  for (const action of ['stop', 'block']) {
    pf(rr, '111', action);
    r = run(['active', '--rr', rr, '--gid', '111']);
    assert.equal(r.status, 2, action);
    assert.match(r.stderr, new RegExp(`111: preflight decision is ${action}`));
    assert.equal(existsSync(join(rr, 'ACTIVE')), false);
    assert.equal(run(['active', '--rr', rr, '--gid', '111', '--dry-run']).status, 0, `dry run ${action}`);
    rmSync(join(rr, 'ACTIVE'));
  }
  pf(rr, '111', 'ask'); pf(rr, '222', 'stop');
  r = run(['active', '--rr', rr, '--gid', '111', '--gid', '222']);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /222/);
  pf(rr, '222', 'proceed');
  assert.equal(run(['active', '--rr', rr, '--gid', '111', '--gid', '222']).status, 0);
});

// I10: project root = CLAUDE_PROJECT_DIR, else git top level of cwd, else cwd (same rule as the stop hook)
test('I10: init without --root and without CLAUDE_PROJECT_DIR roots at the git top level of cwd, else cwd', () => {
  const repo = tmp();
  assert.equal(spawnSync('git', ['init', '-q', repo]).status, 0);
  const sub = join(repo, 'a', 'b'); mkdirSync(sub, { recursive: true });
  const env = { ...process.env }; delete env.CLAUDE_PROJECT_DIR;
  const go = (cwd) => JSON.parse(spawnSync('node', [CLI, 'init', '--gid', '1', '--runid', 'r1'], { cwd, env, encoding: 'utf8' }).stdout);
  const real = (p) => realpathSync(p);
  assert.equal(go(sub).rr, join(real(repo), '.verify-fix-runs', 'r1'));
  const plain = tmp();
  assert.equal(real(go(plain).rr), join(real(plain), '.verify-fix-runs', 'r1'));
  assert.equal(projectRoot({ env: { CLAUDE_PROJECT_DIR: plain }, cwd: sub }), plain);
  assert.equal(real(projectRoot({ env: {}, cwd: sub })), real(repo));
});
