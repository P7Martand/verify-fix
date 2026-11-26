// check-citations.mjs - every cited source path (and line) must exist.
// Cite = [<alias>:]<relative/path>[:<line>]. roots = {alias: absoluteDir}.
import { readFileSync, existsSync, statSync, realpathSync } from 'node:fs';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { resolveRoots } from './roots.mjs';

export const ALIASES = ['prophecy-frontend', 'prophecy', 'prophecy-orchestrate', 'prophecy-knowledge-graph', 'orb-knowledge', 'qa_automation'];

function parse(cite) {
  let alias = null, rest = cite;
  const i = cite.indexOf(':');
  if (i > 0 && ALIASES.includes(cite.slice(0, i))) { alias = cite.slice(0, i); rest = cite.slice(i + 1); }
  const m = rest.match(/^(.*?)(?::(\d+))?$/);
  return { alias: alias ?? 'qa_automation', path: m[1], line: m[2] ? Number(m[2]) : null };
}

function checkOne(cite, roots) {
  const { alias, path, line } = parse(cite);
  const root = roots?.[alias];
  if (!root) return 'no_root';
  const inside = (r, f) => f === r || f.startsWith(r + sep);
  const full = resolve(root, path);
  if (!inside(resolve(root), full)) return 'no_file';
  if (!path || !existsSync(full)) return 'no_file';
  try { if (!inside(realpathSync(root), realpathSync(full))) return 'no_file'; } catch { return 'no_file'; }
  if (line !== null) {
    if (!statSync(full).isFile() || line < 1) return 'line_out_of_range';
    const text = readFileSync(full, 'utf8');
    const n = text === '' ? 0 : text.replace(/\n$/, '').split('\n').length;
    if (line > n) return 'line_out_of_range';
  }
  return null;
}

const SKIP = /^(UNVERIFIED|none|n\/a)$/i;
function collect(input) {
  const out = [];
  if (typeof input === 'string') {
    const re = new RegExp(`(?:${ALIASES.join('|')}):[\\w./@+-]+(?::\\d+)?`, 'g');
    for (const m of input.matchAll(re)) out.push(m[0].replace(/[.,;]+$/, ''));
    return out;
  }
  for (const c of input?.cases ?? []) {
    for (const cl of c.claims ?? [])
      for (const t of String(cl.sourceCite ?? '').split(/[\s,;]+/)) if (t && !SKIP.test(t)) out.push(t);
    for (const e of c.evidence ?? [])
      if (e.kind === 'cite' && e.value) for (const t of String(e.value).split(/[\s,;]+/)) if (t && !SKIP.test(t)) out.push(t);
  }
  return out;
}

// input: ledger object, or KB file text (alias-prefixed cites only). Returns {bad, unchecked}.
export function checkCitations(input, roots = {}) {
  const bad = [], unchecked = [];
  for (const cite of new Set(collect(input))) {
    const reason = checkOne(cite, roots);
    if (reason === 'no_root') unchecked.push({ cite, reason });
    else if (reason) bad.push({ cite, reason });
  }
  return { bad, unchecked };
}

// Per-case variant for the verdict: {bad:[{case,cite,reason}], unchecked:[{case,cite,reason}]}.
export function citationsByCase(ledger, roots = {}) {
  const bad = [], unchecked = [];
  for (const c of ledger?.cases ?? []) {
    const r = checkCitations({ cases: [c] }, roots);
    bad.push(...r.bad.map((b) => ({ case: c.id, ...b })));
    unchecked.push(...r.unchecked.map((b) => ({ case: c.id, ...b })));
  }
  return { bad, unchecked };
}

const USAGE = 'usage: node check-citations.mjs --ledger <ledger.json | kb-file> --roots <json {alias: dir} | auto>\n';
export function cli(argv) {
  let file = null, roots = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--ledger' && i + 1 < argv.length) file = argv[++i];
    else if (argv[i] === '--roots' && i + 1 < argv.length) roots = argv[++i];
    else { process.stderr.write(USAGE); return 2; }
  }
  if (!file || roots === null) { process.stderr.write(USAGE); return 2; }
  let input, rootMap;
  try {
    rootMap = roots === 'auto' ? resolveRoots({}).roots : JSON.parse(roots);
    const text = readFileSync(file, 'utf8');
    input = file.endsWith('.json') ? JSON.parse(text) : text;
  } catch (e) { process.stderr.write(`${e.message}\n${USAGE}`); return 2; }
  const r = checkCitations(input, rootMap);
  process.stdout.write(JSON.stringify(r) + '\n');
  return r.bad.length ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(cli(process.argv.slice(2)));
