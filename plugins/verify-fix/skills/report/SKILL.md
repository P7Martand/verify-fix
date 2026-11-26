---
name: report
description: Use at the end of a verify-fix run, or on its own to recompute a verdict or rebuild a report from an existing `.verify-fix-runs/<runid>` dir. Builds the evidence ledger, computes the verdict with checks/verdict.mjs (never by hand), writes REPORT.md with coverage N/M, assumptions and timing, builds the chaptered walkthrough MP4, the run summary and the ticket comment draft. Works standalone. Not for executing cases, filing bugs or posting to Asana.
user-invocable: true
allowed-tools:
  - Read
  - Write
  - Bash(node *)
  - Bash(jq *)
  - Bash(ffmpeg *)
  - Bash(ffprobe *)
  - Bash(python3 e2e-tests/shell_scripts/skills/verify_fix/*)
  - mcp__claude-in-chrome__gif_creator
---

# verify-fix report

`<plugin_root>` = `${CLAUDE_PLUGIN_ROOT}` (this plugin's install dir). Commands run from the qa_automation repo root; pass `plugin_root` in every subagent prompt.

**Read only:** a local Chrome ticket run needs Steps 1–6 (step 1 Chrome path), the REPORT.md template, 5b "Chrome path"
recordings, and Aggregate. Skip the headless lines and "E2E spec authoring".

Paths are relative to the qa_automation repo root. `RR` = run root `.verify-fix-runs/<runid>`;
`RR/<gid>/` = one ticket's run dir. Scripts live in `<plugin_root>/checks/`.
Inputs per ticket: `RR/<gid>/preflight.json`, `preconditions.json`, the ledger (Chrome path) or the driver's
`verdict.json` / `coverage.json` (headless path), the understanding JSON, `plan-rows.json`,
`harness.json` (headless: `{project_id, project_name, pipeline_name, action}`; Chrome `SETUP`: `{project:{id,name},
pipeline:{id,name}}` = action `created`; absent = given/reused per `preflight.json`), `used-provider.json`, repo/version WARN lines, the run clock. Nothing else — no screenshots re-read
except the one per FAIL chosen during execution.

## Steps (per ticket, in order)

1. **Ledger.** Chrome path: the executor already wrote `RR/<gid>/ledger.json` (`knowledge/ledger.schema.md`).
   Headless path: build it from the driver verdicts (cases from `case-plan.json`; exact repro
   `REPRO` → `repro`, `CC-nn` → `corner`, `SETUP` → `setup`, `TP-nn` → `plan_row`; unexecutable or missing cases →
   `blocked_needs`), from the repo root:
   `node <plugin_root>/checks/build-ledger.mjs --run-dir RR/<gid> --gid <gid> [--case-plan RR/<gid>/case-plan.json]`
   It writes `RR/<gid>/ledger.json` and prints `{"cases":n,"errors":[]}`; exit 1 → fix the errors first.
   Chrome path: validate with `node <plugin_root>/checks/ledger.mjs --ledger RR/<gid>/ledger.json` → `{"errors":[]}`.
2. **Verdict (script only).**
   `node <plugin_root>/checks/verdict.mjs --ledger RR/<gid>/ledger.json --plan-rows auto --run-dir <dir> --roots auto --wanted-provider <p> --used-provider <p> --out RR/<gid>/ticket-verdict.json`
   The script writes `ticket-verdict.json` itself (also printed); never write or edit it by hand. It applies
   `RR/<gid>/annotations.json` (`run-init.mjs annotate`: `bug_gid` / `blocked_needs` / `skipped_reason`; annotation wins).
   - `--plan-rows auto`: reads `RR/<gid>/plan-rows.json`; a `case-plan.json` there must list the same rows (else exit 2
     `plan rows mismatch`). "Only repro" scope with no plan → `'[]'` (refused when `case-plan.json` has `TP` cases).
   - `RR/<gid>/preconditions.json`: every case in `needed_by` of a `not_met` / `unverified` entry is `blocked`
     (`precondition not met: <name>`) whatever its outcome; `"TP-03@on"` (a `needed_states` entry) blocks the whole case.
   - A `pass` needs an evidence file (`path`) or a claim that passed `element-claim.mjs`; `{kind, value}` is context only.
   - Run dir rule: `build-ledger.mjs --run-dir` is always `RR/<gid>`; `verdict.mjs --run-dir` is `RR/<gid>` on the Chrome path and `RR` on the headless path (evidence lives in sibling plan dirs).
   - `--roots auto` resolves `qa_automation`, `prophecy-frontend`, `prophecy`, `prophecy-orchestrate`,
     `prophecy-knowledge-graph`, `orb-knowledge` (`checks/roots.mjs`); a missing root's cites are listed as `unchecked_citations`.
   - `--wanted-provider` = preflight's resolved provider. `--used-provider` = `provider` in `RR/<gid>/used-provider.json`
     (written by the executor, Chrome path; headless: the `<provider>` given to `run-harness.sh` when `harness.json` exists).
     No file / `unknown` → the verdict renders `PASS (provider unverified)`; pass `unknown` explicitly.
   - Output `{verdict, rendered, covered, total, qualifier, missing_rows, cases, unchecked_citations}`.
     The report shows `rendered` verbatim (e.g. `PASS (partial 5/6)`, `PASS (different provider: bigquery)`).
     Exit 2 → the ledger is invalid or an evidence path escapes the run dir: fix and re-run; never write a verdict by hand.
   - Case states: `pass | fail | blocked | skipped`. Blocked is never fail. A case tied to a filed or
     drafted bug is Fail (`bug_gid` annotation / outcome `fail`), never Partial. A fix not on the env (`/release`
     older than the ticket's merge tag) → the cases are `blocked` with `blocked_needs: fix_not_deployed`, not fail.
3. **REPORT.md.** A Haiku/Sonnet subagent (or inline, for one ticket) gets only the inputs above and
   returns the report as markdown text — subagents write no `.md` files.
   The orchestrator writes `RR/<gid>/REPORT.md` with the Write tool. Compress prose; keep evidence values, selectors, routes,
   cites and `verdict_basis` verbatim. Template below.
4. **Video** (step 5b below) — in the background, once per ticket.
5. After every ticket: **Aggregate** (below).
6. The report never removes `RR/ACTIVE`: `verify-fix` does it as the run's last step, after `verify-fix:file-asana`
   (which may file bugs, re-run step 2 and change the Verdict line) and `verify-fix:kb`.

## REPORT.md template

```markdown
# Verification Report: <ticket title>
- **Ticket:** <asana url>   **Mode:** ticket | feature   **Priority:** <P> → <routed model>
- **PR(s):** <urls, or "none — verified from Loom/screenshots/description">
- **Verdict:** <rendered from ticket-verdict.json, verbatim — the run's final ACTIVE removal checks this line>
- **Verdict basis:** <exact artifact + file/route/selector>
- **Provider:** wanted <p> (<basis>) · used <p>
- **Edition × engine:** <detected_cell> (context: <context_slices>)
- **Environment:** <env> (<you | ticket | jenkins | default>)
- **Version:** <ticket version> → <release branch> (<repo SHAs>) — <WARN lines, if any>
- **Login:** <account shown by preflight> (<chrome session | creds source>)
- **Browser:** Chrome (visible) | headless driver
- **Harness:** <project name (id)> / <pipeline> — <action> (<blocker if any>); created assets listed (never deleted)
- **Duration:** <wall min> — product wait <s> vs skill overhead <s>
- **Recording:** <verify-<gid>-walkthrough.mp4 | none — reason (a missing expected video is a run defect)>
- **Date:** <iso date>

## Preflight
<the preflight table, verbatim>
## Assumptions
| Value / precondition | Used | How verified |
## Issue
## Fix
## Coverage matrix
| Row | Scenario | Case | Verdict | Evidence (value · screenshot/HAR · cite) |
## Evidence ledger
| case | claim / expected | observed (value · file) | cite | verdict |
## Missing / blocked cases
## Bugs (drafts or filed links)
## Defaults used and notes
```

- **Assumptions:** every value not stated by the user or the ticket (env, team, fabric, project,
  pipeline, version fallback, test plan) and every environment precondition the ticket needs
  (feature flag, cluster config, connection type, bucket/encryption setup, version deployed), each
  with how it was verified or `UNVERIFIED`. An `UNVERIFIED` precondition makes its cases `blocked`
  (`blocked_needs`), never a guessed PASS/FAIL. Preconditions come from `RR/<gid>/preconditions.json` (one row each:
  name · result · how_checked). If `RR/ACTIVE` has `"session_id":""`, add the line `stop gate inactive`. A
  `WARN <repo>: checkout blocked by local changes, citing <sha> (<branch>)` adds the line
  "frontend source is <branch>, ticket is <version>".
- **Coverage matrix:** one row per `plan-rows.json` id → the case(s) covering it → case verdict;
  `missing_rows` from the verdict output listed as missing. "Only repro" scope: one row.
- **Missing / blocked:** every `blocked` / `skipped` case with its `blocked_needs` / reason.
- **Timing:** wall time from run start to this report. Headless: `product_wait_ms` / `overhead_ms`
  from `coverage.json`; for a single plan sum `verdict.json` `step_timings`:
  `jq '[.step_timings[]? | select(.action=="wait_network" or .action=="wait") | .ms] | add // 0' verdict.json`
  (product wait; the same filter negated gives overhead). Chrome: state wall time and browser-tool
  time. Over 50 min → one line on where the time went; never a reason to cut cases.
- **Defaults used:** every default the run chose instead of asking — the preflight `default` rows.

## 5b. Walkthrough video (once per ticket, background)

When: feature mode always; ticket mode when the routed model is Opus (Jenkins: `VERIFY_RECORD`).
Format is fixed by the builder — never hand-roll ffmpeg cuts:
`intro card → [case card → condensed screen segment → evidence stills] per case → RESULT card`,
1700×870, 15 fps, H.264, no audio, idle time dropped.

Recordings:
- **Chrome path:** the executor records each case with `gif_creator`, one case at a time
  (`start_recording` → steps → `stop_recording` → `export` with `download: true` as `<CASE-ID>.gif`),
  then converts it into the run dir:
  `ffmpeg -y -i <CASE-ID>.gif -movflags +faststart -pix_fmt yuv420p -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=10" -c:v libx264 RR/<gid>/rec/<CASE-ID>.mp4`.
  In `walkthrough.json` each section uses `recording: "rec/<CASE-ID>.mp4"`, `from: "start"`, `to: "end"`.
- **Headless path:** the driver's `recording.webm` (`VERIFY_RECORD=1`); split cases live in sibling
  dirs: reference `../<gid>__<case_id>/recording.webm` and `../<gid>__<case_id>/screenshots/…`;
  `from`/`to` = the screenshots bounding the case (`start`/`end` at the edges, `+N` nudge).

1. Write `RR/<gid>/walkthrough.json` (schema: the builder's docstring):
   - `intro`: title `Verification — Asana <gid>`, subtitle = ticket title, bullets = release · PR +
     one-line fix · env/project/pipeline · "Evidence per case: runtime log + independent read-back".
   - one `section` per case in execution order (exact repro first, then plan rows, then corner
     cases): card `{title: "<CASE-ID> — <name>", subtitle: "<inputs · flags · target>", bullets, accent}`
     (`pass` repro, `case` other case, `fail`/`inconclusive` when it did not pass); `recording`;
     `from`/`to`; `stills` = log proof (4 s) + read-back (3–5 s).
   - optional first `Setup` section; `summary`: `RESULT: <rendered>` + one bullet per case with the
     observed value — same numbers as REPORT.md.
2. Build in the background, once: `python3 e2e-tests/shell_scripts/skills/verify_fix/build-walkthrough.py RR/<gid>`
   (Bash `run_in_background`; `--selftest` checks the offset math). Several rounds still give ONE
   `verify-<gid>-walkthrough.mp4`. GIF preview:
   `ffmpeg -y -i <mp4> -vf "fps=6,scale=850:-2" -t 20 RR/<gid>/verify-<gid>-preview.gif`.
3. One spot-check frame per section (`ffmpeg -ss <t> -frames:v 1`), no iteration loops. Local:
   deliver MP4 + REPORT.md to the user; Jenkins: archived with `.verify-fix-runs/**`.

## Aggregate (once, after every ticket has a report)

1. **Summary table:** `Ticket GID | Title | Mode | Verdict (rendered) | Duration`, then
   `Total: N tickets — X pass, Y fail, Z blocked`.
2. **Blockers, grouped** (`env_down`, `missing_creds`, `missing_link`, `low_confidence`, harness,
   preflight, missing cases) with exactly what would unblock each. A statement in the final
   message, not a question; the user may reply with details for a partial re-run:

   | Blocker | Re-run |
   |---|---|
   | `missing_creds` / `env_down` | execute only (understanding exists) |
   | `low_confidence` | plan re-check + execute |
   | `missing_link` | understand + plan + execute |

   Re-run: fresh `creds.env` (headless), the failed cases only, new REPORT.md, updated table row.
3. **Ticket comment draft:** `Verdict <rendered> on <env> <version>` + 2–4 evidence bullets +
   "Walkthrough MP4 attached". Posting and closing belong to `verify-fix:file-asana` (§0 gate), which rebuilds this draft
   from the new `ticket-verdict.json` after filing bugs (§6); the report never posts or closes.
4. **Hand-offs:** bug drafts from all tickets → `verify-fix:file-asana`; each ticket's `kb_delta`
   plus the run's own findings (amend lessons, harness defects) → `verify-fix:kb`.

## E2E spec authoring (opt-in, local only, after the run)

Only when the user asks. Maximise reuse:
1. Read `.claude/context/automation-inventory.md` (+ `automation-inventory.json`) first.
2. Map steps to existing helpers; ≥80% mapped → reuse (`SignupScenarios.loginIfNotLoggedInQuick()`,
   `ProjectScenarios`, `PipelineScenarios`, `SqlScenarios`, `JobsScenarios`, `FabricScenarios*`,
   `UserScenarios`, `Home`); selectors from existing page objects.
3. New helpers only when none fits, on the right page object / scenario class, no `DelayHelper`
   (`expect.poll` / `toBeVisible`); record them in `automation-inventory.json`.
4. Spec: `e2e-tests/testFrameworks/e2e-tests/test/bugFixes/<gid>.spec.ts`, extends `TestBase`
   (`test/testBase.ts`), one spec per ticket. No lint/format run, no commit.

## Rules
- Never write or edit a verdict by hand; `rendered` comes from `<plugin_root>/checks/verdict.mjs`.
- Every report states duration, verdict + N/M, env + version sources, provider wanted/used, every
  fallback warning, the harness action and the Assumptions block.
- Decisions never read the user's home directory, memory or personal skills. Two exceptions only: (1) `measure-run.py` reading the session transcript (metric only); (2) the executor collecting a `gif_creator` download from the browser's download folder into the run dir.
