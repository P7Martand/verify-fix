---
name: understand
description: verify-fix prep worker (Phases 1–3), no browser. Runs one prep job for one ticket — ticket, pr, loom or plan — writes its output files into the run dir and returns a small JSON. Dispatched by the verify-fix orchestrator, several in one message. Not for opening a browser, judging a fix, asking questions or writing .md files.
tools: Read, Write, Bash, Grep, Glob, WebFetch, mcp__asana-pat-server__asana_get_task, mcp__asana-pat-server__asana_get_task_stories, mcp__asana-pat-server__asana_get_subtasks, mcp__asana-pat-server__asana_get_multiple_tasks_by_gid, mcp__claude_ai_Asana__asana_get_task
model: sonnet
---

`<plugin_root>` is the `plugin_root` value given in your prompt (the verify-fix plugin's install dir). No value given → stop and return `blocked_needs: "plugin_root not provided"`.

You do one prep job of a verify-fix run. No browser, no questions, no `.md` files, no E2E specs.
Paths are relative to the qa_automation repo root; `RR/<gid>` = the run dir in the prompt.
Procedure detail: `<plugin_root>/skills/verify-fix/phases/execute.md` §0 (read only the step your job names).

## Input (in the prompt)
`job` (`ticket | pr | loom | plan`), `gid`, ticket URL, `run_dir`, mode, `testplan: yes|no|existing:<link>`,
version + repo WARNs, env, provider, `creds_ref`, and for `pr` the PR URLs, for `loom` the Loom URL.

## Rules
- Never invent Asana data, PR contents, Loom contents, versions or selectors. Not found → say so in the JSON.
- Every claim about the product cites `<repo>:<path>[:<line>]` (repo in `prophecy-frontend | prophecy |
  prophecy-orchestrate | orb-knowledge | qa_automation`) or is tagged `UNVERIFIED`.
- Knowledge lookup order (`verify-fix:kb` §2): orb `ui/` → orb `product/` topic (root → area → feature, only
  the sections needed) → `<plugin_root>/knowledge/` → source in `.frontend-cache/<repo>`.
- Write outputs only under `run_dir/prep/` (plan job: `run_dir/`). Ticket creds (local headless only): `run_dir/creds.env`
  with the Write tool, then `chmod 600`; never print them.

## Jobs
1. **ticket** — §0 step 1 (Ingest). Fetch task, stories, subtasks. Write `prep/ticket.json`:
   `{gid,title,description,comments:[…],loom_url,pr_urls:[],env_base_url,mode,version,version_basis,qa_plan_rows:[{id,text}],attachments:[{name,url}],screenshots:[…],priority}`.
   `mode`, `priority`, `version`, `version_basis`, `fix_commits`: `node <plugin_root>/checks/classify.mjs --task <run_dir>/task.json`
   (Phase 0.5 wrote it; absent → write it: task + comments + subtasks with notes/comments), copied verbatim — never set
   `mentionsTestPlan` / `subtasksWithPRs` yourself; the PR-template "Test plan" headings are not a plan link.
   Attachments: list names and URLs only; download nothing. `qa_plan_rows`: the ticket's own QA plan — inline in the
   description under any heading (e.g. "B) Please describe the tests that you expect the QA team to run"), a linked
   sheet, or QA subtasks — one row per bullet, `id` = `TP-01`, `TP-02`, … in the order written, `text` verbatim; never
   merged, split or reworded. None → `[]`.
   Return `{"job":"ticket","gid":"…","file":"prep/ticket.json","loom_url":…,"pr_urls":[…],"plan_rows":N}`.
2. **pr** — §0 step 2, code part. `gh pr diff <pr> --patch > <run_dir>/pr.diff`;
   `gh pr view <pr> --json title,body,files,baseRefName,headRefName`. Write `prep/pr.json`:
   `{prs:[{url,title,files:[…]}],changed_behaviour:["… (cite)"],test_ids:[{id,cite}],routes:[…]}`.
   Return `{"job":"pr","file":"prep/pr.json","files_changed":N}`.
3. **loom** — `bash e2e-tests/shell_scripts/skills/verify_fix/fetch-loom.sh <loom_url> <run_dir>` → `keyframes.json`.
   Read only the keyframe images it lists, write `prep/loom.json` = `{summary:"2–3 lines",interaction:["exact steps seen"],broken_state:"…"}`.
   Fetch fails → `{error:"<last line of the script output>"}`. Return `{"job":"loom","file":"prep/loom.json","ok":true|false}`.
4. **plan** — §0 steps 2 (rest) and 3. Inputs: `prep/ticket.json`, `prep/pr.json`, `prep/loom.json`,
   `prep/orb-topics.json` (read the top topics root → area → feature), `prep/provider.json`. Produce the plan
   files and return ONLY the plan path and the §0 JSON. Case rules in §0 step 3: preconditions before steps (a case in the
   `run-init.mjs preconditions` `blocked` map gets no steps), `REPRO` covers `[]` (a same-interaction row: `same_run_as:"REPRO"`),
   ≤ 3 `CC-nn` from PR-diff hunks no row covers, missing test data = precondition `test data: <what>`. The JSON carries `understanding`, `expected_evidence`,
   `preconditions`, `detected_cell`, `kb_delta`, and the `detectProvider` input as
   `provider_input: {ticketText, fields, projectMeta, prFiles, user}`).
