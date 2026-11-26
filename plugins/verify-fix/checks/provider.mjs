// Provider is binding: detect the ticket's data provider; never default, never fall back.
// Precedence: user (run message) > projectMeta > Asana fields > ticket text > PR file paths.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const PROVIDERS = ['databricks', 'snowflake', 'bigquery', 'prophecy_in_memory'];
const B = (s) => `(?<![A-Za-z0-9_])(?:${s})(?![A-Za-z0-9_])`;
// [provider, case-insensitive pattern, case-sensitive pattern]
const ALIASES = [
  ['prophecy_in_memory', B('prophecy[ _-]?in[ _-]?memory|duckdb|prophecy[ -]managed(?=\\s+(?:sql|warehouse|in[ _-]?memory|duckdb))'), B('In[ -]Memory[ -](?:[Ff]abric|[Ww]arehouse|[Ee]ngine|SQL|[Pp]rovider)')],
  ['snowflake', B('snowflake'), B('SF')],
  ['databricks', B('databricks|unity[ -]catalog'), B('DBX')],
  ['bigquery', B('big[ -]?query'), B('BQ')],
];
const NONE = /^\s*(none(\s*\/\s*na)?|n\/?a|-+|null|undefined)?\s*$/i;

// Distinct providers named in text, in alias order. `managed:false` drops the Prophecy-managed alias (Spark label).
export function scan(text, { managed = true, loose = false } = {}) {
  const s = String(text ?? '');
  const out = [];
  for (const [p, ci, cs] of ALIASES) {
    let src = ci;
    if (p === 'prophecy_in_memory' && !managed) src = B('prophecy[ _-]?in[ _-]?memory|duckdb');
    if (p === 'prophecy_in_memory' && managed && loose) src = B('prophecy[ _-]?in[ _-]?memory|duckdb|prophecy[ -]managed(?!\\s*\\(?spark)');
    if (new RegExp(src, 'i').test(s) || (cs && new RegExp(cs).test(s))) out.push(p);
  }
  return out;
}
// Structured provider value (user / projectMeta): case-folded exact aliases first, then free-text scan.
const EXACT = { sf: 'snowflake', snowflake: 'snowflake', dbx: 'databricks', databricks: 'databricks', 'unity catalog': 'databricks',
  bq: 'bigquery', bigquery: 'bigquery', 'big query': 'bigquery', duckdb: 'prophecy_in_memory', prophecyinmemory: 'prophecy_in_memory',
  'prophecy in memory': 'prophecy_in_memory', 'prophecy in-memory': 'prophecy_in_memory', prophecy_in_memory: 'prophecy_in_memory' };
export function normalizeProvider(v) {
  const k = String(v ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  if (EXACT[k]) return [EXACT[k]];
  return scan(v);
}
const has = (v) => v !== undefined && v !== null && !NONE.test(String(v));

const unknown = (basis, source = 'none') => ({ provider: 'unknown', basis, source });
const found = (provider, basis, source) => ({ provider, basis, source });

function fromScan(found_, label, source) {
  if (found_.length === 1) return found(found_[0], `${label}: ${found_[0]}`, source);
  if (found_.length > 1) return unknown(`ambiguous ${label}: ${found_.join(', ')}`, source);
  return null;
}

export function detectProvider({ ticketText, projectMeta, prFiles, user, fields } = {}) {
  if (has(user?.provider)) {
    const r = normalizeProvider(user.provider);
    return fromScan(r, `user.provider "${user.provider}"`, 'user') || unknown(`user.provider "${user.provider}" is not a supported provider`, 'user');
  }
  if (has(projectMeta?.providerType)) {
    return fromScan(normalizeProvider(projectMeta.providerType), 'projectMeta.providerType', 'projectMeta')
      || unknown(`unrecognised project provider: ${projectMeta.providerType}`, 'projectMeta');
  }
  if (fields) {
    const vals = [];
    for (const [k, managed] of [['sqlProvider', true], ['sparkProvider', false]]) {
      if (has(fields[k])) vals.push(...scan(fields[k], { managed, loose: true }));
    }
    const uniq = [...new Set(vals)];
    const r = fromScan(uniq, 'asana fields', 'fields');
    if (r) return r;
  }
  const t = fromScan(scan(ticketText), 'ticket text', 'ticket');
  if (t) return t;
  if (Array.isArray(prFiles) && prFiles.length) {
    const hits = [...new Set(prFiles.flatMap((f) => scan(String(f).replace(/[\\/.]/g, ' '))))];
    const r = fromScan(hits, 'PR file paths', 'prFiles');
    if (r) return r;
  }
  return unknown('no provider named in user input, project, Asana fields, ticket text or PR files');
}

// One of PROVIDERS, 'unknown' (absent / empty / "unknown", any case), or null (not a supported provider).
export function canonicalProvider(v) {
  const k = String(v ?? '').trim().toLowerCase();
  if (!k || k === 'unknown') return 'unknown';
  const r = normalizeProvider(v);
  return r.length === 1 ? r[0] : null;
}
// Case-insensitive via the normaliser.
export function verdictQualifier(wanted, used) {
  const w = canonicalProvider(wanted), u = canonicalProvider(used);
  if (w === 'unknown') return '';
  return w === u ? '' : `different provider: ${u ?? used}`;
}

const USAGE = 'usage: node provider.mjs --input <path-to-json | inline-json>\n  input keys: ticketText, projectMeta{providerType}, prFiles[], user{provider}, fields{sqlProvider,sparkProvider}\n';

function cli(argv) {
  let input = null;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--input' && i + 1 < argv.length) input = argv[++i];
    else { process.stderr.write(USAGE); return 2; }
  }
  if (input === null) { process.stderr.write(USAGE); return 2; }
  let data;
  try { data = JSON.parse(input.trim().startsWith('{') ? input : readFileSync(input, 'utf8')); }
  catch (e) { process.stderr.write(`bad --input: ${e.message}\n${USAGE}`); return 2; }
  process.stdout.write(JSON.stringify(detectProvider(data)) + '\n');
  return 0;
}
if (process.argv[1] === fileURLToPath(import.meta.url)) process.exit(cli(process.argv.slice(2)));
