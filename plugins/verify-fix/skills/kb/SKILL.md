---
name: kb
description: Use when a verify-fix run needs product knowledge (where a page is, how a flow works, known pitfalls) or has new findings to save, or on its own to look something up in or add a confirmed finding to the verify-fix knowledge base. Defines the lookup order (orb ui/, then orb product/ topic, then the skill KB, then source), the pull at run start, the cite-or-UNVERIFIED rule, front matter, and the write-back through kb-merge.sh. Works standalone. Not for judging a fix, executing cases or committing KB changes.
user-invocable: true
allowed-tools:
  - Read
  - Write
  - Edit
  - Bash(git *)
  - Bash(node *)
  - Bash(bash e2e-tests/shell_scripts/skills/verify_fix/*)
---

# verify-fix KB

`<plugin_root>` = `${CLAUDE_PLUGIN_ROOT}` (this plugin's install dir). Commands run from the qa_automation repo root; pass `plugin_root` in every subagent prompt.
Plugin build: `<plugin_root>/knowledge/` is a read-only snapshot. Write-backs go to the qa_automation checkout's `.claude/skills/verify-fix/knowledge/` via `kb-merge.sh` when that directory exists; otherwise leave the `kb-delta-<gid>.md` files in the run dir and say so in the report.

**Read only:** a local Chrome ticket run needs §1 (pull, once in setup), §2 (lookup) and §3 (cite) while running,
and §5 (write-back) at the end. §4 and §6 only when a KB file changes.

Paths are relative to the qa_automation repo root. `KB` = `<plugin_root>/knowledge/`
(index: `KB/README.md`). The KB stays in qa_automation; the skill never commits or pushes it.

## 1. Pull (once per run, in setup before preflight — orchestrator Phase 0 step 5; never again in the run)
1. Local: `git pull --ff-only` in the repo. Fails → one-line warning in the report, continue on the local copy.
2. orb-knowledge dir (`orbDir`): `ORB_KNOWLEDGE_DIR` when set; else `git rev-parse --path-format=absolute --git-common-dir`
   → `/…/qa_automation/.git` → orb dir = `/…/orb-knowledge` (beside the qa_automation root). Confirm with
   `node <plugin_root>/checks/orb.mjs --routes` → `{"ok":true,"sha":"…"}`.
3. Found → `git -C <orb dir> pull --ff-only`. Fails → ONE warning line in the report
   ("orb-knowledge pull failed; using <sha>"), continue on the local clone.
   `{"ok":false,…}` → the warning it prints goes into the report; continue on the bundled KB.
4. Jenkins: fresh checkout, no pull.

## 2. Lookup order (exactly this; stop at the first source that answers; cite it)
1. **orb `ui/`** — routes (`ui/routes.yaml`), flows (`ui/flows/*.yaml`), dismiss: `node <plugin_root>/checks/orb.mjs --routes`,
   `--route <name> --param k=v --env <base>` (deep link), `--flow <name>` (stored steps);
   blocking nag dialogs from `ui/dismiss.yaml`. Rules: `<orb dir>/ui/README.md`.
2. **orb `product/` topic** — `node <plugin_root>/checks/orb.mjs --topics "<kw,kw>"` → top hits;
   read root → area → feature `README.md`, only the sections the job needs (*How to verify*, the
   behaviour in question); `clusters/environments/*` for env facts.
3. **Skill KB** — pick by each file's front-matter `description`. `KB/product-orientation.md` (orchestrator
   reads only this); edition × engine via `KB/editions/ROUTER.md`, ≤3 slices (`_shared.md` + edition +
   engine); `KB/login.md`; `KB/providers.md` for fabrics; grep `KB/navigation.md` / `KB/pitfalls.md` for
   the feature area instead of reading them whole; `KB/verification-recipes/` for the area.
4. **Source at the ticket's version** (the repo cache synced by `verify-fix:preflight` step 3a; dirs from
   `node <plugin_root>/checks/roots.mjs`, which resolves the main checkout's cache from a worktree).
   The code is the final authority: topic or KB disagrees with the code → trust the code, note the
   topic/file may be stale (orb `agents/_shared.md`). `KB/selector-index.json` is a cache for the
   headless driver, never proof (`KB/element-claims.md`).

## 3. Cite or UNVERIFIED
- Every KB fact used for a claim carries its cite: `<alias>:<path>[:<line>]` (alias in
  `prophecy-frontend | prophecy | prophecy-orchestrate | orb-knowledge | qa_automation`) or a bare
  repo-relative path.
- A fact with no source you can open is `UNVERIFIED`. An `UNVERIFIED` fact never decides a case:
  the case is `blocked` until it is confirmed live.
- Check cites in a KB file: `node <plugin_root>/checks/check-citations.mjs --ledger KB/<file>.md --roots auto`.
  A bad cite is fixed or the line marked `UNVERIFIED`, never left.
- Verdict wording (orb `agents/qa.md`): `pass | fail | blocked | skipped`; a check that could not run is
  `blocked` with what it needed — blocked is never fail; the report gives the build tested (repo +
  commit/version) for each repo used.

## 4. Front matter
Every KB `.md` except `README.md` starts with:
```
---
name: <file stem>
description: <what it is for AND what it is not for; one or two lines — this is the router text>
last_verified: <repo>@<sha> <YYYY-MM-DD>
---
```
- UI files (editions, login, navigation, product-orientation, element-claims, existence-checks):
  `prophecy-frontend@<sha>` = the frontend commit you checked against (`built_from_sha` in
  `KB/selector-index.json` when not re-checked). Other files: `qa_automation@<short sha> <date>` of the
  file's last commit, or `orb-knowledge@<sha>` when the facts come from orb.
- `watch_paths` is optional; never invent one. A file you change gets `last_verified` updated to the repo
  + SHA you checked it against and today's date.
- Validate (zero errors required; the `stale` list goes into the report as a warning):
  `node <plugin_root>/checks/kb-validate.mjs --kb <plugin_root>/knowledge --frontend-sha <sha>`
  where `<sha>` is the checkout SHA from `git -C <roots["prophecy-frontend"]> rev-parse --short=12 HEAD`
  (not the selector index's `built_from_sha`; the two differ). A stale file is a warning line in the report, never a blocker.

## 5. Write-back (end of run)
1. Only genuinely new, source-grounded findings confirmed in this run. No speculation, no duplicates
   (scan the target file first). Each entry is dated, and every claim in it cites `repo:path[:line]`
   or is tagged `UNVERIFIED`.
2. Block format, several per file allowed:
   ```
   <!-- target: pitfalls.md -->
   ## <heading>  (added YYYY-MM-DD)
   <body with cite>
   ```
   Target = a file name inside `KB/` (no `/`).
3. Per-ticket subagents return `kb_delta` (this block format, or `null`) and write no `.md` files.
   The orchestrator writes each non-null `kb_delta` verbatim to `RR/<gid>/kb-delta-<gid>.md`
   (`RR` = `.verify-fix-runs/<runid>`), adding its own execution findings (amend lessons, harness
   defects) the same way.
4. ONE merge: `bash e2e-tests/shell_scripts/skills/verify_fix/kb-merge.sh RR <plugin_root>/knowledge`.
5. Compact every touched file (plus `navigation.md`, `pitfalls.md`, `editions/_shared.md`): compress
   prose; keep headings, test-ids, routes, selectors, exact errors, code, target markers, cites and
   dates verbatim; collapse duplicates; drop superseded entries. Net growth is facts, not words.
6. Run §3 on every touched file, then the §4 `kb-validate.mjs` command (zero errors).

## 6. Share
- Local: print (never run) `git add <plugin_root>/knowledge && git commit -m "verify-fix: KB update" && git push`.
- Jenkins: never commit; the Jenkinsfile's `post { always }` step writes KB + `harness-registry.json`
  changes to `kb-delta.patch` (also on timeout/abort) for review.

## Rules
- Never commit or push KB changes yourself.
- Never write an account email, password or token into a KB file.
- Decisions never read the user's home directory, memory or personal skills. Two exceptions only: (1) `measure-run.py` reading the session transcript (metric only); (2) the executor collecting a `gif_creator` download from the browser's download folder into the run dir.
- Standalone lookup: do §2 and answer with the cite. Standalone add: §3–§6 for one block.
