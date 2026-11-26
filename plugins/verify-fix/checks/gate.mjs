// Preflight gate. Pure decision over resolve-config output + existence checks.
// Rules: missing on you/ticket -> stop (local) / block (jenkins); else default | will_create |
// conflict | unchecked (a null value included: "<key> not set and unchecked") -> ask (local) / proceed with
// reasons (jenkins); else proceed.
// version missing (from /release) -> stop/block: fix not deployed. A picked default asks like any default.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';

// never existence-checked
const NO_CHECK = new Set(['browser', 'mode', 'testplan', 'version']);
// existence-checked only when existence.json carries the key (L7): version from /release, browser = Chrome connected
const OPT_CHECK = new Set(['browser', 'version']);
const EXISTENCE = ['exists', 'missing', 'will_create', 'unchecked'];
const SOURCES = ['you', 'ticket', 'default'];
// a default for these never raises a question on its own
const DEFAULT_OK = new Set(['browser', 'mode', 'testplan']);
const has = (v) => v !== undefined && v !== null && v !== '';

export function gateDecision(resolved, existence = {}, host = 'local') {
  if (!['local', 'jenkins'].includes(host)) throw new Error(`bad host: ${host}`);
  const fields = resolved.fields || {};
  const local = host === 'local';
  for (const [k, v] of Object.entries(existence)) {
    if (typeof v !== 'string' || !EXISTENCE.includes(v)) throw new Error(`invalid existence value for ${k}: ${JSON.stringify(v)} (allowed: ${EXISTENCE.join(', ')})`);
  }
  for (const [k, f] of Object.entries(fields)) {
    if (!f || !SOURCES.includes(f.source)) throw new Error(`invalid source for ${k}: ${JSON.stringify(f && f.source)} (allowed: ${SOURCES.join(', ')})`);
  }
  const stops = [];
  const asks = [];
  // provider is always a row: absent / null / empty is treated exactly like `unknown` (I6)
  const keys = [...new Set(['provider', ...Object.keys(fields), ...Object.keys(existence)])];
  for (const key of keys) {
    // connection is an optional row that follows the fabric's provenance
    const f = fields[key] || (key === 'connection' ? fields.fabric : key === 'provider' ? { value: null, source: 'default' } : undefined);
    if (!f) continue;
    const label = key;
    const val = has(f.value) ? `${f.value}` : 'not set';
    const ex = existence[key];
    if (f.conflict) asks.push(`${label}: ${f.source} says ${val}, ${f.conflict.source} says ${f.conflict.value}`);
    if (key === 'provider' && (!has(f.value) || String(f.value).trim().toLowerCase() === 'unknown')) (local ? asks : stops).push('provider unknown');
    if (OPT_CHECK.has(key) && ex !== undefined) {
      if (ex === 'missing') {
        if (key === 'version') { stops.push(`fix not deployed: version ${val} is not on the env`); continue; }
        (local ? asks : stops).push(`browser ${val} is not connected: connect Chrome, or run headless`);
        continue;
      }
      if (key === 'version' && f.source === 'default' && has(f.value)) asks.push(`${label}: ${val} is a default`);
      if (has(f.value) && ex === 'unchecked') asks.push(`${label} ${val} is unchecked (existence not verified)`);
      continue;
    }
    if (NO_CHECK.has(key)) {
      if (!DEFAULT_OK.has(key) && f.source === 'default' && has(f.value)) asks.push(`${label}: ${val} is a default`);
      continue;
    }
    if (ex === 'missing') {
      const from = f.source === 'you' || f.source === 'ticket';
      const msg = key === 'login'
        ? `login ${val} is not signed in: sign in to ${fields.env && fields.env.value} in Chrome, then say continue`
        : `${label} ${val} does not exist (from ${f.source})`;
      // a missing default is a question locally, a blocker on Jenkins
      (from || !local ? stops : asks).push(msg);
      continue;
    }
    if (ex === 'will_create') { asks.push(`${label} ${val} will be created`); continue; }
    if (has(f.value) && f.source === 'default') {
      asks.push(f.picked ? `${label}: ${val} was picked by default${f.pick_rule ? ` (${f.pick_rule})` : ''}` : `${label}: ${val} is a default`);
    }
    if (has(f.value) && (ex === undefined || ex === 'unchecked')) asks.push(`${label} ${val} is unchecked (existence not verified)`);
    // M7: nothing chosen and nothing checked is a reason too (dry run: fabric/project/pipeline)
    if (!has(f.value) && ex === 'unchecked') asks.push(`${label} not set and unchecked`);
  }
  if (stops.length) return { action: local ? 'stop' : 'block', reasons: [...new Set(stops)] };
  if (asks.length) return { action: local ? 'ask' : 'proceed', reasons: [...new Set(asks)] };
  return { action: 'proceed', reasons: [] };
}

const USAGE = 'usage: gate.mjs --resolved <json> --existence <json> --host local|jenkins';
const FLAGS = ['resolved', 'existence', 'host'];

export function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i].replace(/^--/, '');
    if (!argv[i].startsWith('--') || !FLAGS.includes(name)) throw new Error(`unknown argument: ${argv[i]}`);
    if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`flag --${name} needs a value`);
    a[name] = argv[i + 1];
  }
  if (!a.resolved) throw new Error('--resolved is required');
  if (a.host && !['local', 'jenkins'].includes(a.host)) throw new Error(`bad --host: ${a.host}`);
  return a;
}

function cli(argv) {
  let a;
  try { a = parseArgs(argv); } catch (e) { console.error(`${e.message}\n${USAGE}`); process.exit(2); }
  const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
  try {
    const r = json(a.resolved);
    const resolved = r.resolved || r; // accepts resolve-config.mjs output as-is
    console.log(JSON.stringify(gateDecision(resolved, a.existence ? json(a.existence) : {}, a.host || resolved.host || 'local'), null, 2));
  } catch (e) { console.error(`${e.message}\n${USAGE}`); process.exit(2); }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) cli(process.argv.slice(2));
