---
name: testplan
description: Use when creating a QA test plan for a Prophecy feature or fix from an Asana ticket (with optional subtasks) — on its own ("write a test plan for <ticket>") or when verify-fix finds no QA plan in the ticket. Walks code access, context gathering, code-level understanding, an 8-column test plan sheet (P0/P1/P2, automation status) and a separate code-based bug table; ends with the xlsx and the TP-nn case plan verify-fix executes. Works standalone. Not for running the tests, filing bugs or judging a fix.
user-invocable: true
allowed-tools:
  - Read
  - Write
  - AskUserQuestion
  - Bash(gh *)
  - Bash(git *)
  - Bash(node *)
  - Bash(python3 e2e-tests/shell_scripts/skills/verify_fix/*)
  - Bash(bash e2e-tests/shell_scripts/skills/verify_fix/*)
  - mcp__asana-pat-server__*
  - mcp__claude_ai_Asana__*
---

# verify-fix test plan

`<plugin_root>` = `${CLAUDE_PLUGIN_ROOT}` (this plugin's install dir). Commands run from the qa_automation repo root; pass `plugin_root` in every subagent prompt.

**Read only:** plan already in the ticket → read only "When called by verify-fix" and the last phase (PHASE 5).

Paths are relative to the qa_automation repo root. "The ticket's version" = `version` from
`node <plugin_root>/checks/classify.mjs --task <run-dir>/task.json` → `releases/vX.Y.Z`
(`node e2e-tests/shell_scripts/skills/verify_fix/lib/run-tools.mjs release-branch`). Never a constant, never the "Prophecy Version" field.

## When called by verify-fix

Read this first when the verify-fix orchestrator (or its per-ticket subagent) invoked you. It
changes only the questions and the last step; every phase below still runs, in order.
1. **Code access (Phase 0) is answered from the run.** Do not ask. The orchestrator already synced the repos
   (`verify-fix:preflight` step 3a: `ensure-repos.sh`, `--version` only when the ticket states one; worktree → the
   main checkout's script and cache). Checkout dirs: `node <plugin_root>/checks/roots.mjs`. Copy each WARN into the report.
2. **Ticket and subtasks (Phase 1) are answered from the run.** The ticket gid is in your prompt;
   fetch the parent and every subtask yourself. Do not ask whether subtasks exist.
3. **Slack** only if a Slack tool is connected in this session. Not connected → record "Slack not
   checked (no Slack tool)" as a gap. Never ask for Slack context.
4. **Gates fold into the preflight question.** Do not wait at the Context Map or Code Summary
   gates: put both into your return (the report shows them). Anything you would have asked becomes
   a gap in the report, or — only if it changes what runs — a line for the preflight gate's single
   question. You ask nothing yourself.
5. **Jenkins never asks.** A gap becomes a report blocker.
6. **Missing PR or description:** record it as a gap; do not ask, do not guess.
7. **Existing plan in the ticket** — inline in the description under any heading (e.g. "B) Please describe the
   tests that you expect the QA team to run"; `testplan: existing:inline`), a linked sheet/xlsx, or QA subtasks:
   do NOT regenerate it. Skip Phases 0–4. In Phase 5: one row per bullet (or sheet row / subtask), numbered
   `TP-01`, `TP-02`, … in the order written; never merged, split, reordered or reworded; then write
   `plan-rows.json` + `case-plan.json` from it (Phase 5 steps 3–4; skip the xlsx unless asked).
8. Finish with Phase 5 (deliverables). Phase 4 bug rows are drafts: they go to
   `verify-fix:file-asana` only after they are reproduced.

Standalone use: follow the phases exactly as written, with their questions and gates.

ROLE: You are conducting QA test planning and code-level bug analysis for a feature in Prophecy Professional / Finance / Metadata Edition. Work in phases, in order. Do not skip a phase or merge phases. Do not produce final deliverables until the phase says to.

============================================================
PHASE 0 — ACCESS CHECK (do this first, before anything else)
============================================================
I need to test this feature against the ticket's version release branch code, not just ticket descriptions. Before doing anything else, ask me how you should access this code. Give me these options explicitly and wait for my answer:
  a) I give you a GitHub URL and you clone it
  b) I point you to a local path already on this machine
  c) I paste in specific file/diff contents myself for the relevant PRs
  d) Some other method I specify

Do not proceed past this phase until I've answered and you've confirmed you can actually reach the code (e.g. successfully listed files / read the branch).

============================================================
PHASE 1 — CONTEXT GATHERING
============================================================
Parent Asana ticket: Ask me for the Asana Ticket and also ask does it have subtasks or not

If Subtasks are not present : Consider parent ticket for all description and PR(s) mentioned init as source of context. Do not assume, if PR or Description is not present ask me.

If Subtasks are present: This parent ticket has multiple subtasks, and EACH subtask may have its own PR(s) (frontend and/or backend). Do not assume one PR — explicitly enumerate all subtasks under the parent, and for each subtask, enumerate all linked PRs.

Check in any case always if Slack thread(s) with additional context are present in parent ticket or subtask(s) if applicable. Do not assume, if not found ask me if there is any slack thread context present that can produce more context.

Steps:
1. Fetch the parent Asana ticket and list every subtask under it (name, status, description).
2. For each subtask, fetch its description, understand any QA verification steps if present in description ( produce a list of those tickets too where QA tests are not mentioned ) and identify any linked PR(s) and assets (can be github asset as image / video or simply some picture as asana asset) — note which are FE ( prophecy-frontend ) and which are BE (prophecy, prophecy-orchestrate, prophecy-knowledge-graph).

IMPORTANT : PRs can be found not in the description but in comments of the parent / subtask tickets
THIS IS A PR : https://github.com/SimpleDataLabsInc/prophecy-frontend/pull/13069 ✅
THIS IS NOT A PR : https://github.com/user-attachments/assets/999a79aa-ff43-4002-ba79-18577e17c541 ❌

3. Fetch the Slack thread(s) and extract: decisions made, scope changes, edge cases discussed, anything that contradicts or refines the Asana description.
4. Build and show me a Context Map before continuing, in this structure:

   Subtask | Linked PR(s) | Repo (FE/BE) | What it changes | Key decisions from Slack relevant to this subtask | QA Verification Steps Present ?

5. Flag explicitly: any subtask with NO linked PR (may be non-code, e.g. design/docs), and any PR mentioned in Slack that ISN'T linked in Asana (context drift — these matter).

Do not move to Phase 2 until this Context Map is complete and shown to me.

============================================================
PHASE 2 — CODE-LEVEL FEATURE UNDERSTANDING (the ticket's version)
============================================================
Using the repo access established in Phase 0:

1. Locate the actual merged/current state of each PR identified in Phase 1 within the ticket's version branch.
2. For each PR, summarize: what changed (files, key functions/components), and — critically — what the BEFORE behavior was vs AFTER, since "what changed" is what QA needs to test, not just "what exists now."
3. For BE PRs specifically: extract the response contract — new/changed API fields, status codes, error shapes, nullability changes.
4. For FE PRs specifically: extract what UI elements/flows changed, and what assumptions the FE code makes about BE responses (e.g. does it assume a field is always present? does it handle null/error states? what does it do on unexpected values?).
5. Write a short plain-language summary of how this feature works end-to-end in Professional / Finance / Metadata Edition now, referencing the actual code, not just the ticket description. If the code reveals the ticket description is incomplete, outdated, or wrong, call this out explicitly — don't silently follow the ticket over the code.

Show me this summary before continuing to Phase 3.

============================================================
PHASE 3 — TEST PLAN GENERATION
============================================================
Generate a comprehensive test plan covering: happy paths, negative/edge cases, FE-only validation (UI/UX/usability/value display), BE-only validation (API contract, data correctness), and FE-BE integration paths (what FE does with what BE actually sends, per Phase 2 findings).

Output as a single sheet/table with EXACTLY these 8 columns, in this order:

A. Section — hierarchical format x > y > z (e.g. "Professional / Finance / Metadata Edition > Feature Name > Sub-flow"). Be consistent with naming across rows so the sheet can be grouped/filtered by section.
B. Test Scenario — single line, no line breaks, concise (this is a label, not a description).
C. Steps — can be detailed or left blank; when included, numbered and concrete (exact inputs/clicks), not vague. [IMPORTANT] : Steps should not include the direct reference but should use Prophecy friendly terms that User can use. [IMPORTANT] : If there is no definitive name mention the endpoint instead, do not use the direct usage of frontend element instead use navigation endpoint.
D. Priority — mandatory. Use P0/P1/P2 (P0 = blocks release, P1 = should fix before release, P2 = nice to have / minor).
E. Manually Validated — optional, leave blank (I will fill this in after running tests).
F. Comments/Bugs — leave blank unless you have a specific code-based note to flag inline (most bug detail goes in Phase 4 output, not here).
G. Automation Status — mandatory. Use: Automatable / Not Automatable / Already Automated.
H. Automation Type — mandatory. Use: E2E / API / Unit / Manual-only (match to what's realistic given this is Prophecy's testing setup with Playwright/Cucumber for E2E).

Rules:
- Every row must trace back to something in the Context Map or code findings from Phase 1/2 — do not invent generic test cases unrelated to what actually changed.
- Cover both new functionality AND regression risk to adjacent existing functionality the PRs touch.
- Group rows by Section so related scenarios sit together.
- Do not pad the sheet with low-value rows just to look thorough — every row should be something a tester would actually need to check.

Present this as an actual spreadsheet-style table (not prose), ready for me to copy into a sheet.

============================================================
PHASE 4 — CODE-BASED BUGS / EDGE CASES (separate deliverable)
============================================================
Now go back through the code from Phase 2 specifically hunting for bugs and edge cases that exist in the code RIGHT NOW — not test cases to run, but issues you can already see by reading the diffs/logic.

Split this into exactly 3 separate sections/tables:

1. FRONTEND-ONLY BUGS — UI/UX issues, usability problems, incorrect value display/formatting, state handling bugs, anything visible/wrong purely in FE code regardless of what BE sends.

2. BACKEND-ONLY BUGS — issues in BE logic, response correctness, status codes, error handling, data validation — independent of how FE consumes it.

3. FE-BE INTEGRATION MISMATCH BUGS — this is the important one, do it carefully: take the BE response contract you extracted in Phase 2 (fields, types, nullability, error shapes) and compare it AGAINST what the FE code actually assumes/handles. Flag every place where BE sends something the FE doesn't handle correctly — e.g. BE returns null but FE doesn't null-check, BE adds a new enum value but FE's switch/case doesn't cover it, BE error response shape changed but FE error handler expects the old shape, race conditions between FE state and BE async response. Do NOT just list "FE bug" and "BE bug" side by side and call it integration — actually trace the data from BE output through to FE consumption for each one.

For ALL 3 sections, use the EXACT same 8-column format as Phase 3 (Section / Test Scenario / Steps / Priority / Manually Validated / Comments-Bugs / Automation Status / Automation Type), with this adjustment:
- Test Scenario = short bug title
- Steps = exact repro steps (this is critical — I'm filing these as bugs, so steps must be concrete enough for someone else to reproduce without reading the code themselves) [IMPORTANT] : Steps should not include the direct reference but should use Prophecy friendly terms that User can use. [IMPORTANT] : If there is no definitive name mention the endpoint instead, do not use the direct usage of frontend element instead use navigation endpoint. [IMPORTANT] : Recheck the steps and code changes - if it is visible over UI to users or not. If not restrict from mentioning in sheet, Otherwise mention using UI terms visible to users instead of frontend definitive code.
- Comments/Bugs = the actual technical explanation of WHY it's a bug (root cause, file/function if relevant)
- Priority = severity of the bug, not test importance

Do not include speculative bugs you're not reasonably confident about — flag confidence level in Comments/Bugs if something is a "possible issue, needs verification" rather than a confirmed bug.

============================================================
PHASE 5 — DELIVERABLES (xlsx + case plan)
============================================================
Always the last step, standalone and inside verify-fix. `<run-dir>` = `.verify-fix-runs/<runid>/<gid>/`
(standalone: create one with `date +%Y%m%d-%H%M%S` as runid).
1. **Row ids.** Number every Phase 3 row `TP-01`, `TP-02`, … (P0 rows first), written as the
   prefix of column B (`TP-01 | scenario`) so the 8 columns stay unchanged. A plan taken from the ticket keeps
   the ticket's order (When called by verify-fix, item 7).
2. **xlsx.** Write `<run-dir>/testplan.json` = `{"sheets":[{"name":"Test Plan","rows":[[A..H],…]}, {"name":"FE bugs","rows":[…]}, {"name":"BE bugs","rows":[…]}, {"name":"FE-BE mismatch","rows":[…]}]}`,
   then `python3 e2e-tests/shell_scripts/skills/verify_fix/write-testplan-xlsx.py <run-dir>/testplan.json testplans/sheets/<Feature>_<gid>_testplan.xlsx`.
   The writer adds the header row and rejects any row that is not 8 cells. Never hand-roll xlsx.
3. **plan-rows.json.** `<run-dir>/plan-rows.json` = the JSON array of every row id, e.g. `["TP-01","TP-02"]`.
   This is the `--plan-rows` input of `checks/verdict.mjs`; it never omits a row.
4. **case-plan.json.** `<run-dir>/case-plan.json`, shape per `<plugin_root>/knowledge/plan.schema.md`
   "Case plan": `{gid, env_base_url, creds_ref, edition, engine, login, harness?, testplan_rows, cases}`.
   - `testplan_rows` = every row id. Each case: `{case_id, covers: [row ids], priority, steps, evidence}`; P0 first. The ticket's plan gives
     no priority → every `TP-nn` case is `P0`, every `CC-nn` `P1`, `REPRO` `P0`.
   - Case ids: the ticket's exact repro = `REPRO`; one case per plan row with the row's own id (`TP-01` covers
     `["TP-01"]`; a case covering several rows takes the first row's id and lists all in `covers`); corner cases = `CC-01`….
   - `REPRO` `covers: []` always; same interaction as a row → that `TP` case is `same_run_as: "REPRO"` with no steps. Cases
     in the preconditions `blocked` map get no steps; ≤ 3 `CC-nn`, each from a PR-diff hunk no row covers. Exact forms:
     `<plugin_root>/skills/verify-fix/phases/execute.md` §0 step 3.
     `case_id` becomes a directory name: `^[A-Za-z0-9_.-]+$`, no `..`.
   - Never skip or drop a row. A Manual-only or hard-to-drive row still gets a case: driver steps, or
     an explicit read-back of the state. If it truly cannot run, keep the case with
     `"unexecutable": "<reason>"` and no steps/evidence; the run reports it `blocked` with that
     reason as `blocked_needs`, and the verdict cannot be plain PASS.
   - Validate: `node e2e-tests/shell_scripts/skills/verify_fix/validate-plan.mjs <run-dir>/case-plan.json <plugin_root>/knowledge/selector-index.json`.
     It fails on uncovered rows. Fix and re-run until `OK`.
5. **Return** (inside verify-fix): xlsx path, `plan-rows.json`, `case-plan.json`, Context Map, Code
   Summary, gaps, Phase 4 bug rows (drafts). Standalone: show the table, the bug tables and the xlsx path.

============================================================
GENERAL RULES THROUGHOUT
============================================================
- Stay phase-gated. Show your work at each gate (Context Map, Code Summary) before generating final deliverables.
- If at any point the Asana/Slack context contradicts the actual code, trust the code and flag the contradiction — don't silently reconcile it.
- Keep output direct and executable — no filler commentary, no restating these instructions back to me.
- If you hit a wall (can't access a PR, subtask has no detail, etc.), tell me specifically what's missing rather than guessing and moving on.
- Decisions never read the user's home directory, memory or personal skills. Two exceptions only: (1) `measure-run.py` reading the session transcript (metric only); (2) the executor collecting a `gif_creator` download from the browser's download folder into the run dir.
