---
name: verify-fix
description: Use when asked to verify or validate Asana tickets end-to-end on the Prophecy web app — bug-fix tickets (ticket mode) or feature tickets (feature mode) — given ticket URLs and/or an Asana filter/search/project URL to expand. Thin orchestrator; routes to verify-fix:preflight, verify-fix:testplan, verify-fix:report, verify-fix:file-asana, verify-fix:kb. Runs locally in Chrome or headless in Jenkins. Reports pass/fail/blocked per ticket with N/M coverage, evidence and video. Not for writing E2E specs unless asked after the run.
user-invocable: true
allowed-tools:
  - Read
  - Write
  - Edit
  - Agent
  - Skill
  - TodoWrite
  - AskUserQuestion
  - Bash(gh *)
  - Bash(git *)
  - Bash(curl *)
  - Bash(jq *)
  - Bash(yt-dlp *)
  - Bash(ffmpeg *)
  - Bash(ls *)
  - Bash(mkdir *)
  - Bash(cat *)
  - Bash(command *)
  - Bash(node *)
  - Bash(python3 e2e-tests/shell_scripts/skills/verify_fix/*)
  - Bash(date *)
  - Bash(chmod 600 .verify-fix-runs/*)
  - Bash(cp -R .verify-fix-runs/*)
  - Bash(cp .verify-fix-runs/*)
  - Bash(ffprobe *)
  - Bash(npx playwright *)
  - Bash(e2e-tests/shell_scripts/skills/verify_fix/*)
  - Bash(bash e2e-tests/shell_scripts/skills/verify_fix/*)
  - WebFetch
  - mcp__asana-pat-server__*
  - mcp__claude_ai_Asana__*
  - mcp__playwright__*
  - mcp__claude-in-chrome__*
---

# /verify-fix — ticket + feature validation (v3.2)

`<plugin_root>` = `${CLAUDE_PLUGIN_ROOT}` (this plugin's install dir). Commands run from the qa_automation repo root; pass `plugin_root` in every subagent prompt.

Thin orchestrator: decisions are scripts in `<plugin_root>/checks/` (`C`) or sibling skills. Follow
the steps literally, in order. Paths from the repo root; `RR` = `.verify-fix-runs/<runid>`; `RR/<gid>/` = one ticket.
"Invoke `verify-fix:x`" = the Skill tool, or Read `<plugin_root>/skills/x/SKILL.md` and follow it.
**Local Chrome run: skip every line marked headless / Jenkins.**

**Invoke:** `/verify-fix [--feature|--ticket] [--host local|jenkins] [--mode auto|ticket|feature] [--testplan auto|yes|no] [--dry-run] <urls…>`
- `<urls…>`: task URLs and/or project / board / saved-search / filter / My Tasks URLs (Phase 0.5).
  No URL: local → ask for one; Jenkins → fail. `--feature`/`--ticket` = `--mode feature|ticket` (default `auto`).
- `--testplan`: `auto` = the ticket's own plan, else build one; `yes` = build one even if the
  ticket has a plan; `no` = exact repro + the ticket's own QA steps only.
- `--dry-run`: Phase 0 → 0.7 (no browser call: every existence key `unchecked`, no exception; no question) → Phases 1–3, then stop:
  ACTIVE has `dry_run:true`, no Asana write, no Phase 4–7; print the tables + each plan path (`evals/model-matrix.sh`).

**Hard rule: never guess.** Not sure how to verify → the case is `blocked` with the precise gap; carry on. A blocked
ticket never stops the run. Verdict states: `pass | fail | blocked | skipped`.

## Run message overrides
Precedence everywhere: `run message > ticket > defaults` (`defaults.yaml`).
1. What the user states in the run message wins over the ticket: env, account/session,
   project/pipeline link, provider, fabric, scope ("only repro", "also raise bugs"), model, browser.
2. Each goes into `--user` of `node C/run-init.mjs partials` (`verify-fix:preflight` step 1b → `RR/<gid>/pf-user.json`); the table lists it with source `you`.
3. A ticket link or ticket text never overrides a stated value; a conflict shows in the table.

## Host detection
1. `--host` wins. 2. Else `JENKINS_URL` or `BUILD_ID` set → `jenkins`. 3. Else `local`. Jenkins never waits for input,
never commits (KB/registry → `kb-delta.patch`), writes to Asana only when `FILE_BUGS=true` / `POST_COMMENT=true`, never reads creds from ticket text.

## Browser
1. Local = Chrome via `claude-in-chrome`, the session already signed in, in a tab the user sees,
   on every model. Never sign in or out, never type a password; a wrong account/env shows in preflight.
2. Chrome not connected (local) → ONE ask: "connect Chrome, or run headless". Headless → step 3.
3. Jenkins (or headless chosen) = the headless driver fleet (`run-fleet.sh`); Playwright MCP
   (`<plugin_root>/jenkins/mcp.json`) only for bounded exploration.
4. Several tickets run one after another in Chrome; more than three → Phase 0.7 offers the fleet.

## Question policy
The only questions a run asks: (1) the preflight gate's one question (`verify-fix:preflight`
step 6, once per run for all tickets); (2) the Chrome-not-connected ask; (3) the end-of-run Asana
write gate (`verify-fix:file-asana` §0) for the writes the run message did not name — skipped when the run message already said
to do all of them. The run message authorises only what it names: "raise/file bugs" → bugs; "post/comment on the
ticket" → the comment; "close" → close.
Jenkins never asks (a gap becomes a report blocker); subagents never ask. Anything the ticket, the
code or a default answers is never asked; the report states the default used.

## Defaults — env, creds, version
- **Env:** run message → the ticket's `https://<host>.prophecy.io` base → Jenkins `ENV_URL`
  (`VERIFY_ENV_URL`) → `https://staging.cloud.prophecy.io`, the logged-in user's own team and its
  default fabric. Never a shared team, never another host (`config.yml`, uitesting, regression). Report `env_source`.
- **Creds, Chrome path:** the signed-in Chrome session as-is; no password.
- **Creds, headless** (`resolveCreds`, `lib/run-tools.mjs`; no shared account): run message → ticket
  (local) → `VERIFY_EMAIL`/`VERIFY_PASSWORD` → `EMAIL_MAIN`/`PASSWORD_MAIN` → saved session
  (`VERIFY_STORAGE_STATE`, a usable login alone) → Jenkins `EMAIL`/`PASSWORD` → none: Jenkins
  `blocked: missing_creds`; local one line: add `VERIFY_*` to `.env.local`, or for SSO `bash e2e-tests/shell_scripts/skills/verify_fix/save-session.sh --env-url <env>`.
  Plan `creds_ref`: `default` | `ticket`. Passwords only in per-plan `creds.env` (deleted after the run).
- **Version** = `C/classify.mjs` `version` (+ `version_basis`). Candidates: bot-comment tags "PR merged … | Tag: X" and "cherry-picked to branch releases/vA.B.C | Tag: X".
  Pick the one on the env's `/release` branch (`--release`), else (dry run / release unknown) the LOWEST cherry-pick tag, else the merge tag, else the QA Release Tag field.
  "Prophecy Version" = the version the bug was reported on, never the fix version. `version` null → no `--version` flag (Phase 0.6; env `/release`, then default branch, each a WARN). Never asked.

## Scope (every ticket)
Scope rule: exact repro + every QA test-plan row, plus corner cases.
1. **Exact repro** (`REPRO`): the ticket's own repro; the Loom's exact interaction when there is one. `REPRO` covers no plan row
   (`covers` / `testplan_rows` always `[]`); N/M counts only `TP-nn`. Repro is the same interaction as a plan row → `REPRO` runs once and that `TP` case records `same_run_as: "REPRO"` (no steps; reuses its evidence; `knowledge/ledger.schema.md`).
2. **QA test plan:** every row of the plan in the Asana ticket — inline in the description under any heading (e.g.
   "B) Please describe the tests that you expect the QA team to run") → `testplan: existing:inline`, a linked
   sheet/xlsx, or QA subtasks. Rows are `TP-01…` in the order written, one row per bullet; never regenerated,
   merged or split. No plan in the ticket → invoke `verify-fix:testplan` to build one.
3. **Corner cases** (`CC-nn`), never counted in N/M: only behaviours changed in the PR diff that no plan row covers; at most 3;
   each names its diff hunk (`repo:path:line`); one needing infrastructure the plan rows do not need is dropped, not blocked. Case ids:
   `REPRO`, `TP-nn` (one case per plan row, same id; several rows → `testplan_rows`), `CC-nn`, `SETUP` (Chrome harness).
4. Order: preconditions → steps. A case in the preconditions `blocked` map gets that `blocked_needs` and NO steps; `unexecutable` =
   preconditions met, the tooling cannot drive it. A row that cannot run is `blocked`, never dropped. "only repro" → the repro alone.

## Modes
Mode = `C/classify.mjs` `mode` (it calls `classifyTicket`). **Ticket mode:** validate from what the ticket provides; missing pieces
become report blockers; video on Opus. **Feature mode** (subtasks with PRs, a linked plan sheet/doc, a comment/subtask asking for a
plan, or `--feature`): the ticket's plan is first-class, never regenerated; else `verify-fix:testplan` (xlsx + `case-plan.json`, rows
`TP-nn`, P0 first); video always. Both: every plan row is covered by a case (`validate-plan.mjs` fails on uncovered rows); the report
carries the coverage matrix and N/M. Bugs found are drafted; filing waits for Phase 6.

## Provider
Providers, exact strings: `databricks`, `snowflake`, `bigquery`, `prophecy_in_memory`.
1. `node <plugin_root>/checks/provider.mjs --input <json file | inline json>`, input
   `{"ticketText":"<title, description, comments, repro>","fields":{"sqlProvider":"","sparkProvider":""},"projectMeta":{"providerType":""},"prFiles":[],"user":{"provider":""}}`
   (`user.provider` = the run message's provider; omit a key you do not have). `prFiles` = for each PR link in the ticket (read-only) `gh pr view <url> --json files -q '.files[].path'`.
2. `{provider, basis, source}` is binding; it goes into `pf-ticket.json` / `pf-user.json` for preflight.
   Another provider needs the user's explicit choice; `verdict.mjs` then renders `PASS (different provider: X)`.
3. Used provider: the provider of the fabric the run actually used (the executor writes
   `RR/<gid>/used-provider.json`; `existence-checks.md` §3) → `verdict.mjs --used-provider`; wanted =
   preflight's resolved provider. Either missing or `unknown` → `PASS (provider unverified)`, never plain PASS. Fabric facts: `knowledge/providers.md`.

## Assumptions
REPORT.md's "Assumptions" (`verify-fix:report`) lists every value the user or ticket did not state and every precondition
(`RR/<gid>/preconditions.json`: feature flag, cluster config, connection type, bucket/encryption setup, version deployed),
each verified or `UNVERIFIED`. An unverifiable one makes its cases `blocked`, never a guessed PASS/FAIL.

## Flow
0 setup → 0.5 classify → 0.6 repos → 0.7 preflight gate → 1–3 prep (no browser) → 3.5 harness → 4 execute (Chrome executor |
`run-fleet.sh`) → 5 `verify-fix:report` → 6 `verify-fix:file-asana` (write gate) → 7 `verify-fix:kb` (`kb-merge.sh`).

## Phase 0 — Setup (once)
1. **Asana MCP:** `mcp__asana-pat-server__asana_list_workspaces`, else `mcp__claude_ai_Asana__asana_list_workspaces`. Both fail → stop:
   "Asana MCP not connected — set `ASANA_TOKEN` in `.env.local` (`asana-pat-server`, `.mcp.json`) or enable the Asana plugin; restart, re-run."
2. **Browser** (not on `--dry-run`): local → load browser tools once: ToolSearch `select:mcp__claude-in-chrome__browser_batch,mcp__claude-in-chrome__javascript_tool,mcp__claude-in-chrome__navigate,mcp__claude-in-chrome__computer,mcp__claude-in-chrome__find,mcp__claude-in-chrome__read_page,mcp__claude-in-chrome__gif_creator,mcp__claude-in-chrome__read_network_requests` (skip if already available),
   then `tabs_context_mcp`; not connected → the Browser 2 ask. Jenkins → `mcp__playwright__*`.
3. **CLIs:** `command -v yt-dlp ffmpeg ffprobe gh jq node`; `gh auth status`. Missing → the install
   line as a report warning; never a question. Jenkins: `setup.sh --non-interactive` checked.
4. **Creds (headless path):** `bash e2e-tests/shell_scripts/skills/verify_fix/write-creds.sh --check [--env-url <env>]`
   prints only source + email/session name — never read `.env.local` yourself. Exit 3 → local:
   the Defaults line, then re-check; Jenkins: every ticket `blocked: missing_creds`.
5. **KB:** `verify-fix:kb` §1 (local `git pull --ff-only`, orb-knowledge pull; Jenkins no pull).
   The orchestrator reads only `knowledge/product-orientation.md`.
6. Run dirs once Phase 0.5 has the GIDs: `node C/run-init.mjs init --gid <gid>…` → `{runid, rr, dirs}`; `RR` = `rr`
   (`<root>/.verify-fix-runs/<runid>`; project root = `CLAUDE_PROJECT_DIR`, else `git rev-parse --show-toplevel`, else cwd — the stop hook uses the same rule). Start the run clock.

## Phase 0.5 — Resolve inputs, classify
- URL types: task = `.../0/<pid>/<gid>`, `.../<gid>/f`, `.../task/<gid>`, bare GID; project =
  `.../0/<project_gid>/list|board`; search = `.../0/search/<gid>` or advanced search; task list = My Tasks `.../list`.
- Collections: non-closed tasks only (`completed_since=now`; search `completed: false`); print how many closed were skipped.
  Search params → `asana_search_tasks`: `any_tags.ids=A~B` → `tags_any`, `not_tags.ids` → `tags_not`, `custom_field_<gid>.selected_options=<opt>`
  → `custom_fields`, people → `assignee_any`/`created_by_any`. Fails → drop stale ids, retry; print count, titles, what was dropped.
- Flatten to deduped GIDs and print them. Zero or cannot expand → say what is needed, stop. >15 → waves of 5, with progress.
- Then Phase 0 step 6 (run dirs). Per ticket (cheap fetch): task + comments + subtasks (each with notes + comments) →
  `RR/<gid>/task.json`; `node C/classify.mjs --task RR/<gid>/task.json [--override ticket|feature]` → `{mode, priority, basis,
  version, version_basis, fix_commits}`, binding (nobody sets its inputs by hand; a "Test plan" template heading is not a plan link);
  then routed model, provider, the ticket's QA plan if any.
- Test plan, decided once per run by the orchestrator: plan in the ticket → `existing:<link>` (inline → `existing:inline`);
  else `--testplan` / Jenkins `TESTPLAN` (`auto` = build); never a question. Each ticket gets
  `testplan: yes|no|existing:<link>`. One `TodoWrite` item per GID, done when its REPORT.md exists.

## Phase 0.6 — Version-matched repos
`verify-fix:preflight` step 3a, exactly (`--version` only when the ticket states one; git worktree → the main
checkout's `ensure-repos.sh`; local changes → WARN + cite that SHA). Copy every `WARN` into the ticket's report.
One checkout at a time: group tickets by version. Headless: `bash e2e-tests/shell_scripts/skills/verify_fix/refresh-selector-index.sh`
(rebuilds via `build-selector-index.sh` only when the frontend SHA moved).

## Phase 0.7 — Preflight gate
1. Per ticket, `verify-fix:preflight` steps 1–5 with run dir `RR/<gid>/` (`pf-user.json` from the run
   message, `pf-ticket.json` from the ticket + Provider output); each writes its `RR/<gid>/preflight.json`.
2. Print every table. Ask ONE combined question, only if some ticket's decision is `ask`: "Proceed with
   these, or tell me what to change (name the ticket)". More than 3 tickets locally: one line under the
   tables offers the headless fleet, inside that same question (never a second). A `stop` / `block`
   ticket is reported blocked and excluded; the rest continue. No `ask` → no question.
3. Right after the gate, write the stop-gate marker `RR/ACTIVE` (`gids` = the tickets that proceed):
   `node C/run-init.mjs active --rr RR --gid <gid>… [--dry-run]` → `{session_id, started_at, gids, dry_run:false|true, stop_gate_inactive}`.
   Empty `CLAUDE_CODE_SESSION_ID` (`stop_gate_inactive: true`) → each report's Assumptions gets the line
   `stop gate inactive`. Each gid needs `preflight.json`, `ledger.json`, `ticket-verdict.json`, `REPORT.md` before the session can end.
4. Cases in a ticket's preconditions `blocked` map (preflight step 3d) go into `RR/<gid>/ledger.json` as
   `blocked_needs: "<reason>"` now, and are left out of execution.
5. A run that cannot continue: write `RR/BLOCKED.md` (what blocked, what would unblock), then `node C/run-init.mjs done --rr RR`.

## Phases 1–3 — Understand and plan (fresh per-ticket subagent, no browser)
Prep fan-out, prompt and return JSON: `phases/execute.md` §0.A–0.B (≈5 tickets per message; Loom via
`fetch-loom.sh`); await every result; unparseable / wrong GID / error → re-dispatch. The prompt adds `testplan: yes|no|existing:<link>`, `creds_ref`,
run dir `RR/<gid>/`. Subagents never open a browser, never ask, never write `.md` files; ticket creds (local
headless only) go to `RR/<gid>/creds.env` via the Write tool + `chmod 600`. They return the plan path + the §0 JSON
(`"kb_delta"` included); the orchestrator saves a non-null one as `RR/<gid>/kb-delta-<gid>.md`.
**Reconciliation gate:** results == GIDs from Phase 0.5. Print `Understand complete: N/N — R ready, B blocked`; missing → re-dispatch.

## Phase 3.5 — Harness (headless path)
`phases/execute.md` §1–§2 (split + creds) first, then §3: `_verify-harness.spec.ts` via
`run-harness.sh` finds or creates `vf_<gid>_<provider>` + `vf_<gid>_pipe`, `registry-upsert`,
`reuse` on the next run. Sequential; never deletes. Chrome path: `phases/execute.md` §9 step 0 (`SETUP` case).

## Phase 4 — Execute
`phases/execute.md`. Chrome path (§9): one executor in the visible tab, each case appended to `RR/<gid>/ledger.json`,
recorded with `gif_creator`. Headless (§4–§6): `run-fleet.sh` once per run root; read only `verdict.json` /
`coverage.json`; one amend-and-rerun cycle. Every run ends with `cleanup-run.sh RR`.

## Phases 5–7 — Report, Asana, KB
5. `verify-fix:report`: ledger → `verdict.mjs` (writes `ticket-verdict.json`) → REPORT.md → walkthrough (`build-walkthrough.py`) → summary → comment draft.
6. `verify-fix:file-asana`: gate, dedupe, template, MP4, priority reset; per filed bug `run-init.mjs annotate` → verdict
   re-run → REPORT.md Verdict line + comment draft rebuilt → only then post (§6).
7. `verify-fix:kb` §5–§6: `kb-delta-<gid>.md` → `kb-merge.sh` → compact; Jenkins → `kb-delta.patch`.
Last step of the run, after 7: `node C/run-init.mjs done --rr RR` (refuses until REPORT.md's Verdict line = `ticket-verdict.json`).

## Speed rules
Levers only — never fewer cases (`phases/execute.md` §10). Prep in parallel, no browser; one executor, several steps per browser call; exploration **≤ 20 MCP calls** per ticket; one amend-and-rerun cycle, then `blocked`; JSON, not page dumps.

## Never skip
Never skip, drop or time-cut a planned case — every case always runs, no time cut-off. A case with no verdict is reported **missing**
and the ticket can never be a plain PASS — it renders `PASS (partial N/M)` and the report lists the missing rows. A case that cannot run stays in the plan, `blocked` (Scope 4; `unexecutable` only when the tooling cannot drive it).
Every resolved GID gets a result (no sampling). Over target → say where the time went; never cut cases. Every report states duration (headless: `product_wait_ms` vs `overhead_ms` from `coverage.json`), verdict + N/M, provider
wanted/used, env + version sources, Assumptions, warnings, harness action.

## Model routing
Not a judgement. Priority = the Asana Priority custom field only (`P0`–`P3`), else `unknown`. **P0 → Sonnet**
(`claude-sonnet-5`); **P1/P2/P3/unknown → Opus** (`claude-opus-4-8`) at effort `medium`; run message or Jenkins `MODEL`
overrides. The routed model applies to the orchestrator's judgement steps only; subagents always use their pinned
model (`.claude/agents/`); REPORT.md and Asana formatting → the reporter subagent, which returns the markdown; the orchestrator writes every `.md` file.

## Video
Feature mode always; ticket mode on Opus (Jenkins `RECORD=true|false` forces it). `verify-<gid>-walkthrough.mp4` + GIF (`verify-fix:report` 5b); a filed bug requires its MP4; a missing expected video is a run defect.

## Guardrails
- **Evidence or blocked:** a verdict cites an observed artifact tied to the change; HTTP 200 alone,
  full-page `innerText` or a screenshot of "nothing there" is not evidence. Verdict by script only.
- **Element claims:** a claim that an element is present / absent / scrollable / not scrollable /
  disabled needs a source cite AND `probe-element.js` JSON (`knowledge/element-claims.md`), and must pass
  `node <plugin_root>/checks/element-claim.mjs --claim … --target … --source-cite … --probes …`.
  Not ok → the claim is `UNVERIFIED`, its case is `blocked`. Never from a screenshot.
- **Prep never opens a browser. Cite-or-block** every selector and element claim. **Never invent** Asana data, PR, Loom
  contents or versions. **No destructive clicks** (Confirm/Delete) without telling the user first; harness never deletes.
  **Headless logins:** one password login per identity (`run-harness.sh`, fleet preflight); drivers
  reuse the session; failed login → `missing_creds`; logout = session reset (`login.md`).
- **KB:** pull at start, merge at the end, never auto-commit or push. **Never mint a Prophecy PAT**
  without asking. **Never write a password, token or session file** into plans, logs, reports,
  Asana or artifacts. Decisions never read the user's home directory, memory or personal skills. Two exceptions only:
  (1) `measure-run.py` reading the session transcript (metric only; not found → `speed: not measured`); (2) the executor
  collecting a `gif_creator` download from the browser's download folder into the run dir.
