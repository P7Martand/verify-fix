#!/usr/bin/env node
// Ticket classification from the Asana task JSON: mode (via classifyTicket), priority, fix version.
// Nobody sets mentionsTestPlan / subtasksWithPRs by hand; this module computes them.
//   node classify.mjs --task <asana task json> [--release <env /release version or releases/vX.Y.Z>] [--override ticket|feature] [--repo-root <dir>]
// Task JSON: Asana get_task output (`{data:{…}}` or the bare task) with `comments` or `stories` ([{text}]),
// `subtasks` ([{name, notes, comments?}]) and optional `attachments` ([{name}]) added by the ticket job.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { resolveRoots } from './roots.mjs';
// Plugin build: run-tools.mjs lives in the qa_automation checkout, not in the plugin.
import { execFileSync as __efs } from 'node:child_process';
import { existsSync as __ex } from 'node:fs';
import { join as __join } from 'node:path';
import { pathToFileURL as __url } from 'node:url';
const __qaRoot = (() => {
  if (process.env.QA_AUTOMATION_DIR) return process.env.QA_AUTOMATION_DIR;
  try { return __efs('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return process.cwd(); }
})();
const __runTools = __join(__qaRoot, 'e2e-tests/shell_scripts/skills/verify_fix/lib/run-tools.mjs');
if (!__ex(__runTools)) {
  console.error(`verify-fix: qa_automation checkout not found (looked for ${__runTools}). Run from the qa_automation repo root or set QA_AUTOMATION_DIR.`);
  process.exit(2);
}
const { classifyTicket, releaseBranchFromVersion } = await import(__url(__runTools).href);

const str = (x) => (typeof x === 'string' ? x : '');
const taskOf = (t) => (t && t.data && typeof t.data === 'object' ? t.data : t || {});
const fieldName = (f) => str(f && f.name).replace(/\*/g, '').trim().toLowerCase();
const field = (t, name) => (taskOf(t).custom_fields || []).find((f) => fieldName(f) === name);
const fieldText = (t, name) => {
  const f = field(t, name);
  return f ? str(f.display_value) || str(f.enum_value && f.enum_value.name) || str(f.text_value) : '';
};
const commentTexts = (t) => {
  const d = taskOf(t);
  return [...(d.comments || []), ...(d.stories || [])]
    .filter((c) => !c.resource_subtype || c.resource_subtype === 'comment_added' || c.type === 'comment')
    .map((c) => str(c.text));
};
const description = (t) => str(taskOf(t).notes);

const PR_RE = /https:\/\/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+/;
const URL_RE = /https?:\/\/[^\s<>()"']+/g;
// spreadsheet = a plan sheet wherever it is linked
const isSheet = (u) => /docs\.google\.com\/spreadsheets\//i.test(u) || /\.(xlsx|xls|csv)(?:$|[?#])/i.test(u);
const isDoc = (u) => /docs\.google\.com\/document\/|\.atlassian\.net\/wiki\/|notion\.so\/|sharepoint\.com\/|onedrive\.live\.com\//i.test(u);
const PLAN_WORDS = /\btest[ -]?(plan|cases?)\b/i;
// the standard PR-template headings: never a test-plan mention on their own
const TEMPLATE_LINE = /^\s*(test plan\s*:?\s*|\(mandatory if asana has tag.*\)|[ab]\) please describe the (dev )?tests .*)$/i;
const SECTION_B = /^\s*b\) please describe the tests that you expect the qa team to run/i;
const BULLET = /^\s*([-*•]|\d+[.)]|https?:\/\/)/;
const ASK_PLAN = /\b(write|create|prepare|add|draft|need|share|make)\b[^.\n]{0,40}\btest[ -]?plan\b|\btest[ -]?plan\b[^.\n]{0,30}\b(needed|required|pending|missing)\b/i;

// lines under heading B (up to the first line that is neither blank nor a bullet / link)
function sectionBLines(text) {
  const out = [];
  let inB = false;
  for (const line of text.split('\n')) {
    if (SECTION_B.test(line)) { inB = true; continue; }
    if (!inB) continue;
    if (line.trim() === '' || BULLET.test(line)) { out.push(line); continue; }
    inB = false;
  }
  return new Set(out);
}

function linksPlan(text) {
  const inB = sectionBLines(text);
  for (const line of text.split('\n')) {
    const urls = line.match(URL_RE) || [];
    for (const u of urls) {
      if (isSheet(u)) return true;
      if (!isDoc(u)) continue;
      const rest = line.split(u).join(' ');
      if (inB.has(line) || (!TEMPLATE_LINE.test(rest) && PLAN_WORDS.test(rest))) return true;
    }
  }
  return false;
}

export function mentionsTestPlan(t) {
  const d = taskOf(t);
  if ((d.attachments || []).some((a) => isSheet(str(a && a.name)))) return true;
  if ([description(t), ...commentTexts(t)].some(linksPlan)) return true;
  const asks = (s) => s.split('\n').filter((l) => !TEMPLATE_LINE.test(l)).some((l) => ASK_PLAN.test(l));
  if (commentTexts(t).some(asks)) return true;
  for (const s of d.subtasks || []) {
    if (PLAN_WORDS.test(str(s.name)) || asks(str(s.notes)) || linksPlan(str(s.notes))) return true;
  }
  return false;
}

export function subtasksWithPRs(t) {
  return (taskOf(t).subtasks || []).filter((s) =>
    [str(s.name), str(s.notes), str(s.html_notes), ...(s.comments || []).map((c) => str(c.text))].some((x) => PR_RE.test(x)),
  ).length;
}

export function priorityOf(t) {
  const m = fieldText(t, 'priority').match(/^\s*P([0-3])\b/i);
  return m ? `P${m[1]}` : 'unknown';
}

const VER = /\d+\.\d+\.\d+(?:\.\d+)?/;
const cmpVer = (a, b) => {
  const x = a.split('.').map(Number), y = b.split('.').map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) - (y[i] || 0);
  return 0;
};
const lowest = (list) => [...list].sort((a, b) => cmpVer(a.tag, b.tag))[0];
const envBranch = (release) => {
  if (!release) return null;
  const m = String(release).match(/releases\/v(\d+\.\d+\.\d+)/);
  return m ? `releases/v${m[1]}` : releaseBranchFromVersion(String(release));
};

// Fix version. "Prophecy Version" is the version the bug was reported on: never read here.
export function pickVersion(t, release) {
  const cands = [];
  for (const text of commentTexts(t)) {
    const cp = text.match(/cherry-picked to branch (releases\/v\d+\.\d+\.\d+)\s*\|\s*Tag:\s*(\S+)/i);
    if (cp && VER.test(cp[2])) { cands.push({ kind: 'cherry-pick', tag: cp[2].match(VER)[0], branch: cp[1] }); continue; }
    const mg = text.match(/PR merged\b[^|]*\|\s*Tag:\s*(\S+)/i);
    if (mg && VER.test(mg[1])) { const tag = mg[1].match(VER)[0]; cands.push({ kind: 'merge', tag, branch: releaseBranchFromVersion(tag) }); }
  }
  const br = envBranch(release);
  let miss = '';
  if (br) {
    const on = cands.filter((c) => c.branch === br);
    if (on.length) {
      const c = lowest(on);
      return { version: c.tag, version_basis: `${c.kind} tag on env release ${br}` };
    }
    miss = ` (not on env release ${br})`;
  }
  const picks = cands.filter((c) => c.kind === 'cherry-pick');
  if (picks.length) return { version: lowest(picks).tag, version_basis: `lowest cherry-pick tag${miss || ' (env release unknown)'}` };
  const merges = cands.filter((c) => c.kind === 'merge');
  if (merges.length) return { version: lowest(merges).tag, version_basis: `merge tag${miss}` };
  const qa = (fieldText(t, 'qa release tag').match(new RegExp(VER.source, 'g')) || []).map((tag) => ({ tag }));
  if (qa.length) return { version: lowest(qa).tag, version_basis: `QA Release Tag field${miss}` };
  return { version: null, version_basis: 'none: no Tag in bot comments and no QA Release Tag' };
}

// Fix commits per PR: the merge commit on the default branch + the commit on each "cherry-picked to branch <b>".
// A cherry-pick has its own SHA: a precondition names the commit on the TARGET ENV's release branch, never the main SHA.
// Found by `git -C <cache>/<repo> log <branch> --grep "(#<pr>)" --format=%H -1`; missing cache/branch -> sha:null.
const PR_URL_G = /https:\/\/github\.com\/[^/\s]+\/([^/\s]+)\/pull\/(\d+)/g;
function findCommit(dir, branch, pr) {
  if (!dir) return { sha: null, subject: null };
  for (const ref of [branch, `origin/${branch}`]) {
    try {
      const out = execFileSync('git', ['-C', dir, 'log', ref, '--grep', `(#${pr})`, '--format=%H%x09%s', '-1'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
      if (out) { const [sha, ...subj] = out.split('\t'); return { sha, subject: subj.join('\t') }; }
    } catch { /* no such branch here */ }
  }
  return { sha: null, subject: null };
}
export function fixCommits(t, { roots } = {}) {
  const texts = [description(t), ...commentTexts(t)];
  const prs = [];
  const seen = new Set();
  for (const text of texts) for (const m of text.matchAll(PR_URL_G)) {
    const k = `${m[1]}#${m[2]}`;
    if (!seen.has(k)) { seen.add(k); prs.push({ repo: m[1], pr: m[2], base: (text.match(/against branch (\S+?):/) || [])[1] || null }); }
  }
  const picks = [];
  for (const text of commentTexts(t)) {
    const cp = text.match(/cherry-picked to branch (releases\/v\d+\.\d+\.\d+)/i);
    if (cp) picks.push({ branch: cp[1], repo: (text.match(/Repo:\s*(\S+)/i) || [])[1] || null });
  }
  const out = [];
  for (const p of prs) {
    const dir = roots && roots[p.repo];
    const branches = [p.base || 'main', ...picks.filter((c) => !c.repo || c.repo === p.repo).map((c) => c.branch)];
    for (const branch of [...new Set(branches)]) out.push({ repo: p.repo, branch, ...findCommit(dir, branch, p.pr) });
  }
  return out;
}

export function classify(t, { override, release, repoRoot } = {}) {
  const d = taskOf(t);
  const inputs = {
    projectGids: [...new Set([...(d.projects || []).map((p) => p.gid), ...(d.memberships || []).map((m) => m.project && m.project.gid)].filter(Boolean))],
    typeField: fieldText(t, 'type') || null,
    subtasksWithPRs: subtasksWithPRs(t),
    mentionsTestPlan: mentionsTestPlan(t),
  };
  if (override) inputs.override = override;
  const mode = classifyTicket(inputs);
  const basis = override
    ? `override ${override}`
    : `type=${inputs.typeField ?? 'none'}, subtasksWithPRs=${inputs.subtasksWithPRs}, mentionsTestPlan=${inputs.mentionsTestPlan} -> ${mode}`;
  const { roots } = resolveRoots({ repoRoot: repoRoot || process.cwd() });
  return { mode, priority: priorityOf(t), basis, ...pickVersion(t, release), fix_commits: fixCommits(t, { roots }), inputs };
}

const USAGE = 'usage: classify.mjs --task <asana task json file> [--release <version|releases/vX.Y.Z>] [--override ticket|feature] [--repo-root <dir>]';
function cli(argv) {
  const a = {};
  for (let i = 0; i < argv.length; i += 2) {
    const k = argv[i];
    if (!['--task', '--release', '--override', '--repo-root'].includes(k) || argv[i + 1] === undefined) { console.error(USAGE); process.exit(2); }
    a[k.slice(2)] = argv[i + 1];
  }
  if (!a.task || (a.override && !['ticket', 'feature'].includes(a.override))) { console.error(USAGE); process.exit(2); }
  let t;
  try { t = JSON.parse(readFileSync(a.task, 'utf8')); } catch (e) { console.error(`cannot read --task: ${e.message}\n${USAGE}`); process.exit(2); }
  console.log(JSON.stringify(classify(t, { override: a.override, release: a.release, repoRoot: a['repo-root'] })));
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) cli(process.argv.slice(2));
