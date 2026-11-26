// orb.mjs - read-only access to the orb-knowledge repo (routes, flows, topics). No YAML dependency.
import { existsSync, statSync, readFileSync, readdirSync, openSync, readSync, closeSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

// ---------- minimal YAML (maps, lists, quoted/plain scalars, flow {}/[] , block scalars, comments) ----------
function parseFlow(s, i = 0) {
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const quoted = () => {
    const q = s[i++]; let out = '';
    while (i < s.length && s[i] !== q) {
      if (q === '"' && s[i] === '\\') { const n = s[++i]; out += n === 'n' ? '\n' : n === 't' ? '\t' : n; i++; }
      else if (q === "'" && s[i] === "'" && s[i + 1] === "'") { out += "'"; i += 2; }
      else out += s[i++];
    }
    i++; return out;
  };
  const plain = (stops) => { const st = i; while (i < s.length && !stops.includes(s[i])) i++; return s.slice(st, i).trim(); };
  const value = () => {
    ws();
    if (s[i] === '{') {
      i++; const o = {};
      for (;;) {
        ws(); if (s[i] === '}') { i++; break; }
        const k = s[i] === '"' || s[i] === "'" ? quoted() : plain(':,}');
        ws(); let v = null;
        if (s[i] === ':') { i++; v = value(); }
        o[k] = v; ws(); if (s[i] === ',') i++;
        if (i >= s.length) break;
      }
      return o;
    }
    if (s[i] === '[') {
      i++; const a = [];
      for (;;) {
        ws(); if (s[i] === ']') { i++; break; }
        a.push(value()); ws(); if (s[i] === ',') i++;
        if (i >= s.length) break;
      }
      return a;
    }
    if (s[i] === '"' || s[i] === "'") return quoted();
    ws(); return scalar(plain(',}]'));
  };
  const v = value();
  return [v, i];
}

function scalar(t) {
  t = t.trim();
  if (t === '' || t === '~' || t === 'null') return null;
  if (t === 'true') return true;
  if (t === 'false') return false;
  if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
  return t;
}

function inlineValue(t) {
  t = t.trim();
  if (t[0] === '{' || t[0] === '[' || t[0] === '"' || t[0] === "'") return parseFlow(t)[0];
  return scalar(t.replace(/\s+#.*$/, ''));
}

const KEY = /^("[^"]*"|'[^']*'|[^\s:#'"\-\[{][^:]*?|-[^\s:][^:]*?)\s*:(?:\s+(.*))?$/;

export function parseYaml(text) {
  const raw = text.replace(/\r/g, '').split('\n');
  const lines = raw.map((l, n) => {
    const m = l.match(/^( *)(.*)$/);
    return { n, indent: m[1].length, text: m[2], blank: m[2] === '' || m[2].startsWith('#') };
  });
  let p = 0;
  const skip = () => { while (p < lines.length && lines[p].blank) p++; };

  function block(indent) {
    skip();
    if (p >= lines.length) return null;
    return lines[p].text === '-' || lines[p].text.startsWith('- ') ? list(lines[p].indent) : map(lines[p].indent);
  }
  function blockScalar(parentIndent, style) {
    const parts = []; let ind = null;
    while (p < lines.length) {
      const l = lines[p];
      if (l.text === '' && l.indent < (ind ?? Infinity)) { parts.push(''); p++; continue; }
      if (l.text !== '' && l.indent <= parentIndent) break;
      if (ind === null) ind = l.indent;
      parts.push(raw[l.n].slice(ind)); p++;
    }
    while (parts.length && parts[parts.length - 1] === '') parts.pop();
    const keepNl = style.startsWith('|');
    return keepNl ? parts.join('\n') : parts.join(' ').replace(/ +/g, ' ');
  }
  function entry(l, indent, obj) {
    const m = l.text.match(KEY);
    if (!m) throw new Error(`yaml: cannot parse line ${l.n + 1}: ${l.text}`);
    let key = m[1];
    if (key[0] === '"' || key[0] === "'") key = key.slice(1, -1);
    const rest = m[2] === undefined ? '' : m[2].trim();
    p++;
    if (rest === '' || rest.startsWith('#')) {
      skip();
      const nx = lines[p];
      if (nx && (nx.indent > indent || (nx.indent === indent && nx.text.startsWith('- ')))) obj[key] = block(nx.indent);
      else obj[key] = null;
    } else if (/^[>|][+-]?$/.test(rest)) obj[key] = blockScalar(indent, rest);
    else obj[key] = inlineValue(rest);
  }
  function map(indent) {
    const obj = {};
    for (;;) {
      skip();
      if (p >= lines.length || lines[p].indent !== indent || lines[p].text.startsWith('- ')) break;
      entry(lines[p], indent, obj);
    }
    return obj;
  }
  function list(indent) {
    const arr = [];
    for (;;) {
      skip();
      const l = lines[p];
      if (!l || l.indent !== indent || !(l.text === '-' || l.text.startsWith('- '))) break;
      const rest = l.text.slice(1).trimStart();
      const off = indent + (l.text.length - rest.length);
      if (rest === '') { p++; skip(); arr.push(lines[p] && lines[p].indent > indent ? block(lines[p].indent) : null); continue; }
      const first = { ...l, indent: off, text: rest };
      if (rest[0] !== '{' && rest[0] !== '[' && rest[0] !== '"' && rest[0] !== "'" && KEY.test(rest)) {
        lines[p] = first; arr.push(map(off));
      } else { p++; arr.push(inlineValue(rest)); }
    }
    return arr;
  }
  return block(0);
}

// front matter (first --- block) of a file; reads only the head of the file.
export function frontMatter(file) {
  let head = '';
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(16384); const n = readSync(fd, buf, 0, buf.length, 0); head = buf.toString('utf8', 0, n);
  } finally { closeSync(fd); }
  return frontMatterOf(head);
}
export function frontMatterOf(text) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!m) return null;
  try { return parseYaml(m[1]); } catch { return null; }
}

// ---------- orb dir resolution ----------
const WARN = 'orb-knowledge not found — set ORB_KNOWLEDGE_DIR; continuing on the bundled KB';
const isOrb = (d) => { try { return !!d && statSync(d).isDirectory() && existsSync(join(d, 'ui', 'routes.yaml')); } catch { return false; } };

function gitMeta(dir) {
  const git = (...a) => { try { return execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; } };
  const sha = git('rev-parse', '--short=12', 'HEAD');
  const last_commit_date = git('log', '-1', '--format=%cI');
  return { ...(sha ? { sha } : {}), ...(last_commit_date ? { last_commit_date } : {}) };
}

export function orbDir(env = process.env, { repoRoot = process.cwd() } = {}) {
  try {
    const cands = [];
    if (env?.ORB_KNOWLEDGE_DIR) cands.push(resolve(env.ORB_KNOWLEDGE_DIR));
    try {
      const common = execFileSync('git', ['-C', repoRoot, 'rev-parse', '--git-common-dir'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      cands.push(join(dirname(dirname(resolve(repoRoot, common))), 'orb-knowledge'));
    } catch { /* not a git repo */ }
    for (const d of cands) if (isOrb(d)) return { dir: d, ok: true, ...gitMeta(d) };
  } catch { /* fall through */ }
  return { dir: null, ok: false, warning: WARN };
}

// ---------- routes / flows ----------
export function routes(dir) {
  const doc = parseYaml(readFileSync(join(dir, 'ui', 'routes.yaml'), 'utf8'));
  const out = {};
  for (const r of doc?.routes ?? []) { const { name, ...rest } = r; out[name] = rest; }
  return out;
}

export function routeUrl(dir, name, params = {}, envBase = '') {
  const r = routes(dir)[name];
  if (!r) throw new Error(`unknown route: ${name}`);
  const path = r.path.replace(/\{(\w+)\}/g, (_, k) => {
    if (params[k] === undefined || params[k] === null || params[k] === '') throw new Error(`missing param ${k} for route ${name}`);
    return encodeURIComponent(String(params[k]));
  });
  return String(envBase).replace(/\/+$/, '') + path;
}

export function flow(dir, name) {
  if (!/^[\w-]+$/.test(name)) throw new Error(`unknown flow: ${name}`);
  const f = join(dir, 'ui', 'flows', `${name}.yaml`);
  if (!existsSync(f)) throw new Error(`unknown flow: ${name}`);
  const doc = parseYaml(readFileSync(f, 'utf8'));
  return doc?.steps ?? [];
}

// ---------- topics ----------
function walkReadmes(d, out = []) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walkReadmes(p, out);
    else if (e.name === 'README.md') out.push(p);
  }
  return out;
}

export function topicsFor(dir, keywords, { limit = 5 } = {}) {
  const kws = (Array.isArray(keywords) ? keywords : String(keywords).split(',')).map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (!kws.length || !existsSync(join(dir, 'product'))) return [];
  const aliasByTopic = {};
  const af = join(dir, 'catalog', 'aliases.generated.yaml');
  if (existsSync(af)) {
    try {
      for (const f of Object.values(parseYaml(readFileSync(af, 'utf8'))?.features ?? {}))
        if (f?.topic) aliasByTopic[f.topic] = (f.aliases ?? []).map((a) => String(a).toLowerCase());
    } catch { /* aliases are optional */ }
  }
  const scored = [];
  for (const file of walkReadmes(join(dir, 'product'))) {
    const fm = frontMatter(file);
    if (!fm) continue;
    const rel = relative(dir, file);
    const name = String(fm.name ?? '').toLowerCase();
    const desc = String(fm.description ?? '').toLowerCase();
    const aliases = aliasByTopic[rel] ?? [];
    let score = 0;
    for (const k of kws) {
      if (name.includes(k)) score += 3;
      if (desc.includes(k)) score += 2;
      score += 2 * aliases.filter((a) => a.includes(k)).length;
    }
    if (score > 0) scored.push({ path: rel, name: fm.name, description: String(fm.description ?? '').trim(), last_verified: fm.metadata?.last_verified ?? fm.last_verified ?? null, score });
  }
  return scored.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, limit);
}

// ---------- CLI ----------
const USAGE = 'usage: node orb.mjs --routes | --route <name> [--param k=v ...] --env <base> | --flow <name> | --topics "<kw,kw>"\n';
export function cli(argv, env = process.env) {
  let cmd = null, arg = null, base = '', limit = 5; const params = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], nx = () => (i + 1 < argv.length ? argv[++i] : undefined);
    if (a === '--routes') cmd = 'routes';
    else if (a === '--route' || a === '--flow' || a === '--topics') { cmd = a.slice(2); arg = nx(); if (arg === undefined) { process.stderr.write(USAGE); return 2; } }
    else if (a === '--param') { const kv = nx(); const j = kv?.indexOf('=') ?? -1; if (j < 1) { process.stderr.write(USAGE); return 2; } params[kv.slice(0, j)] = kv.slice(j + 1); }
    else if (a === '--env') { base = nx(); if (base === undefined) { process.stderr.write(USAGE); return 2; } }
    else if (a === '--limit') limit = Number(nx()) || 5;
    else { process.stderr.write(USAGE); return 2; }
  }
  if (!cmd) { process.stderr.write(USAGE); return 2; }
  const o = orbDir(env);
  if (!o.ok) { process.stdout.write(JSON.stringify({ ok: false, warning: o.warning }) + '\n'); return 0; }
  try {
    let result;
    if (cmd === 'routes') result = routes(o.dir);
    else if (cmd === 'route') result = { url: routeUrl(o.dir, arg, params, base) };
    else if (cmd === 'flow') result = flow(o.dir, arg);
    else result = topicsFor(o.dir, arg, { limit });
    process.stdout.write(JSON.stringify({ ok: true, sha: o.sha, result }) + '\n');
    return 0;
  } catch (e) { process.stdout.write(JSON.stringify({ ok: false, error: e.message }) + '\n'); return 1; }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(cli(process.argv.slice(2)));
