// kb-validate.mjs - KB markdown freshness: required front matter + citation check.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { frontMatterOf } from './orb.mjs';
import { checkCitations } from './check-citations.mjs';

const LV = /^([a-z0-9_-]+)@([0-9a-f]{7,12}) (\d{4}-\d{2}-\d{2})$/;

function walk(d, out = []) {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name.endsWith('.md') && e.name !== 'README.md') out.push(p);
  }
  return out;
}

export function kbValidate(kbDir, { roots, frontendSha } = {}) {
  const errors = [], stale = [];
  if (!statSync(kbDir, { throwIfNoEntry: false })?.isDirectory()) return { errors: [{ file: kbDir, error: 'kb dir not found' }], stale };
  for (const f of walk(kbDir).sort()) {
    const file = relative(kbDir, f);
    const text = readFileSync(f, 'utf8');
    const fm = frontMatterOf(text);
    if (!fm) { errors.push({ file, error: 'missing front matter' }); continue; }
    for (const k of ['name', 'description']) if (!fm[k]) errors.push({ file, error: `missing ${k}` });
    const lv = fm.last_verified ?? fm.metadata?.last_verified;
    const m = typeof lv === 'string' ? lv.match(LV) : null;
    if (!lv) errors.push({ file, error: 'missing last_verified' });
    else if (!m) errors.push({ file, error: `bad last_verified: ${lv}` });
    else if (frontendSha && m[1] === 'prophecy-frontend' && !frontendSha.startsWith(m[2]) && !m[2].startsWith(frontendSha))
      stale.push({ file, last_verified: lv });
    if (roots) for (const b of checkCitations(text, roots).bad) errors.push({ file, error: `bad citation ${b.cite}: ${b.reason}` });
  }
  return { errors, stale };
}

const USAGE = 'usage: node kb-validate.mjs --kb <dir> [--roots <json>] [--frontend-sha <sha>]\n';
export function cli(argv) {
  let kb = null, roots, sha;
  for (let i = 0; i < argv.length; i++) {
    const v = () => (i + 1 < argv.length ? argv[++i] : undefined);
    if (argv[i] === '--kb') kb = v();
    else if (argv[i] === '--roots') { const r = v(); try { roots = JSON.parse(r); } catch { process.stderr.write(USAGE); return 2; } }
    else if (argv[i] === '--frontend-sha') sha = v();
    else { process.stderr.write(USAGE); return 2; }
  }
  if (!kb) { process.stderr.write(USAGE); return 2; }
  const r = kbValidate(kb, { roots, frontendSha: sha });
  process.stdout.write(JSON.stringify(r) + '\n');
  return r.errors.length ? 1 : 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(cli(process.argv.slice(2)));
