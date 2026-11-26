// group-cases.mjs - group test cases that share browser setup; plan per-call step batches.
import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const stable = (v) => Array.isArray(v) ? v.map(stable)
  : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])])) : v;

export function setupHash(c) {
  const key = JSON.stringify(stable({ project: c.project ?? null, pipeline: c.pipeline ?? null, setup: c.setup ?? [] }));
  return createHash('sha1').update(key).digest('hex').slice(0, 12);
}

// -> Case[][]; repro group first, others in first-appearance order, input order inside a group.
export function groupCases(cases) {
  const groups = new Map();
  for (const c of cases ?? []) {
    const h = setupHash(c);
    if (!groups.has(h)) groups.set(h, []);
    groups.get(h).push(c);
  }
  const all = [...groups.values()];
  const i = all.findIndex((g) => g.some((c) => c.kind === 'repro'));
  if (i > 0) all.unshift(...all.splice(i, 1));
  return all;
}

const isAssert = (s) => !!(s && typeof s === 'object' && s.assert === true);

function batchSteps(steps, max) {
  const out = []; let cur = [];
  for (const s of steps ?? []) {
    cur.push(s);
    if (isAssert(s) || cur.length >= max) { out.push(cur); cur = []; }
  }
  if (cur.length) out.push(cur);
  return out;
}

// case -> step[][] ; array of cases (a group) -> [{id, batches}]
export function planBatches(input, { maxStepsPerCall = 8 } = {}) {
  const max = Math.max(1, maxStepsPerCall);
  if (Array.isArray(input)) return input.map((c) => ({ id: c.id, batches: batchSteps(c.steps, max) }));
  return batchSteps(input?.steps, max);
}

const USAGE = 'usage: node group-cases.mjs --cases <json | file>\n';
export function cli(argv) {
  if (argv.length !== 2 || argv[0] !== '--cases') { process.stderr.write(USAGE); return 2; }
  let cases;
  try {
    const raw = existsSync(argv[1]) ? readFileSync(argv[1], 'utf8') : argv[1];
    cases = JSON.parse(raw);
    if (!Array.isArray(cases)) cases = cases.cases;
    if (!Array.isArray(cases)) throw new Error('cases must be an array');
  } catch (e) { process.stderr.write(`${e.message}\n${USAGE}`); return 2; }
  process.stdout.write(JSON.stringify(groupCases(cases).map((g) => g.map((c) => c.id))) + '\n');
  return 0;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(cli(process.argv.slice(2)));
