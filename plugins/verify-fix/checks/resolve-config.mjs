// Deterministic run-config resolution. Precedence: you (run message) > ticket > default.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

export const KEYS = ['env', 'login', 'team', 'provider', 'fabric', 'project', 'pipeline', 'version', 'browser', 'mode', 'testplan'];
const ROWS = [['Env', 'env'], ['Login', 'login'], ['Team', 'team'], ['Provider', 'provider'], ['Fabric', 'fabric'],
  ['Project', 'project'], ['Pipeline', 'pipeline'], ['Version', 'version'], ['Browser', 'browser']];
const EXISTENCE = { exists: 'exists', missing: 'MISSING', will_create: 'WILL CREATE', unchecked: 'unchecked' };

// Flat YAML: `key: scalar` and one nested level (`key:` then indented `sub: scalar`).
export function parseDefaults(text) {
  const out = {};
  let parent = null;
  for (const raw of text.split('\n')) {
    const line = raw.replace(/(^|\s)#.*$/, '');
    if (!line.trim()) continue;
    const m = line.match(/^(\s*)([A-Za-z0-9_]+):(?:\s+(.*))?$/);
    if (!m) continue;
    const val = m[3] === undefined ? undefined : scalar(m[3].trim());
    if (!m[1]) { if (val === undefined) { out[m[2]] = {}; parent = m[2]; } else { out[m[2]] = val; parent = null; } }
    else if (parent) out[parent][m[2]] = val === undefined ? null : val;
  }
  return out;
}
function scalar(s) {
  if (s === '' || s === 'null' || s === '~') return null;
  return s.replace(/^(['"])(.*)\1$/, '$2');
}

function originOf(url) {
  try { return new URL(url).origin; } catch { return null; }
}
const norm = (v) => String(v).replace(/\/+$/, '');
const has = (v) => v !== undefined && v !== null && v !== '';

// picked: values preflight chose for a default (e.g. the provider's fabric, the personal team's name):
// {key: value | {value, rule}}; fills only a default field whose value is null or `own`.
export function resolveConfig({ user = {}, ticket = {}, defaults = {}, host = 'local', picked = {} }) {
  const fields = {};
  const sources = [['you', user], ['ticket', ticket]];
  for (const key of KEYS) {
    const cands = [];
    for (const [source, obj] of sources) {
      if (has(obj[key])) cands.push({ source, value: obj[key] });
      if (key === 'env' && !has(obj.env)) {
        const o = originOf(obj.project) || originOf(obj.pipeline);
        if (o) cands.push({ source, value: o, derived: true });
      }
    }
    let def = defaults[key];
    if (key === 'browser') def = (defaults.browser || {})[host];
    if (key === 'fabric') def = (defaults.fabric || {})[user.provider ?? ticket.provider];
    if (typeof def === 'object') def = null;
    if (has(def)) cands.push({ source: 'default', value: def });
    if (!cands.length) { fields[key] = { value: null, source: 'default' }; continue; }
    const win = cands[0];
    const f = { value: win.value, source: win.source };
    // conflicts are only recorded between you and ticket, never against a default
    const other = win.source === 'default' ? null
      : cands.slice(1).find((c) => c.source !== 'default' && norm(c.value) !== norm(win.value));
    if (other) f.conflict = { source: other.source, value: other.value };
    fields[key] = f;
  }
  for (const [key, p] of Object.entries(picked || {})) {
    const f = fields[key];
    const value = p && typeof p === 'object' ? p.value : p;
    if (!f || f.source !== 'default' || !has(value) || (has(f.value) && f.value !== 'own')) continue;
    fields[key] = { value, source: 'default', picked: true, pick_rule: (p && typeof p === 'object' && p.rule) || null };
  }
  return { fields, host };
}

function existenceLabel(e) {
  if (e === undefined) return EXISTENCE.unchecked;
  if (!Object.hasOwn(EXISTENCE, e)) throw new Error(`unknown existence value: ${e}`);
  return EXISTENCE[e];
}

export function renderTable(resolved, existence = {}) {
  const rows = ROWS.map(([label, key]) => {
    const f = resolved.fields[key];
    return [label, has(f.value) ? String(f.value) + (f.picked ? ' (picked)' : '') : '—', existenceLabel(existence[key]),
      f.source + (f.conflict ? ` (≠ ${f.conflict.source}: ${f.conflict.value})` : '')];
  });
  const w = [0, 1, 2].map((i) => Math.max(...rows.map((r) => r[i].length)));
  return rows.map((r) => `${r[0].padEnd(w[0])}  ${r[1].padEnd(w[1])}  ${r[2].padEnd(w[2])}  ${r[3]}`.trimEnd()).join('\n');
}

const USAGE = 'usage: resolve-config.mjs --user <json> --ticket <json> [--defaults <yaml>] [--host local|jenkins] [--existence <json>] [--picked <json|file>]';
const FLAGS = ['user', 'ticket', 'defaults', 'host', 'existence', 'picked'];

export function parseArgs(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i += 2) {
    const name = argv[i].replace(/^--/, '');
    if (!argv[i].startsWith('--') || !FLAGS.includes(name)) throw new Error(`unknown argument: ${argv[i]}`);
    if (argv[i + 1] === undefined || argv[i + 1].startsWith('--')) throw new Error(`flag --${name} needs a value`);
    a[name] = argv[i + 1];
  }
  if (a.host && !['local', 'jenkins'].includes(a.host)) throw new Error(`bad --host: ${a.host}`);
  return a;
}

function cli(argv) {
  let a;
  try { a = parseArgs(argv); } catch (e) { console.error(`${e.message}\n${USAGE}`); process.exit(2); }
  const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
  const defPath = a.defaults || resolve(dirname(fileURLToPath(import.meta.url)), '../defaults.yaml');
  const resolved = resolveConfig({
    user: a.user ? json(a.user) : {}, ticket: a.ticket ? json(a.ticket) : {},
    defaults: parseDefaults(readFileSync(defPath, 'utf8')), host: a.host || 'local',
    picked: a.picked ? (a.picked.trim().startsWith('{') ? JSON.parse(a.picked) : json(a.picked)) : {},
  });
  console.log(JSON.stringify({ resolved, table: renderTable(resolved, a.existence ? json(a.existence) : {}) }, null, 2));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) cli(process.argv.slice(2));
