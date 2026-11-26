# Phase: execute (1–3 prep · 3.5 harness · 4 Chrome executor / driver fleet)

**Read only:** Chrome path reads §0, §9, §10 only; headless reads §1–§8 (and §0, §10).

§0 is the prep fan-out and the per-ticket prep subagents' procedure. §1–§8 run every planned case through the headless
driver (Jenkins, or headless chosen locally); §9 is the local Chrome executor path. The orchestrator writes
files and launches scripts; it reads back only `verdict.json` / `coverage.json` / `ledger.json`.
Paths are from the repo root; `RR` = the run root `.verify-fix-runs/<runid>` (use absolute paths
where a command `cd`s).

## 0. Prep — Phases 1–3 (fresh per-ticket subagents, no browser)

**0.A Prep fan-out — ONE message, all calls in parallel, no browser.** Per ticket (`<gid>`, `RR/<gid>/prep/`
created first with `mkdir -p`):
- (a) Agent `verify-fix:understand`, `job: ticket` — ticket + stories + subtasks + attachments list → `prep/ticket.json`.
- (b) Agent `verify-fix:understand`, `job: pr` — PR URLs from the Phase 0.5 fetch → `pr.diff` + `prep/pr.json`
  (changed behaviour + files). No PR URL → skip.
- (c) Agent `verify-fix:understand`, `job: loom`, `model: "haiku"` — `fetch-loom.sh` → `prep/loom.json` summary.
  No Loom URL → skip.
- (d) Bash `node <plugin_root>/checks/orb.mjs --topics "<3–6 feature keywords from the title>" > RR/<gid>/prep/orb-topics.json`
  (`{"ok":false,…}` → the warning goes into the report; the plan job uses the skill KB).
- (e) Bash `node <plugin_root>/checks/provider.mjs --input RR/<gid>/provider-input.json > RR/<gid>/prep/provider.json`
  (input written first from the Phase 0.5 fetch + `pf-user.json`).
Several tickets → their (a)–(e) in the same message, ≈5 tickets per message. The orchestrator reads only
each agent's small return JSON and `prep/provider.json` — never `pr.diff`, keyframes or page text.

**0.B Plan job.** After every 0.A result: one Agent `verify-fix:understand`, `job: plan`, per ticket (parallel,
one message). It reads `prep/*.json`, reads the top orb topics root → area → feature (only the sections
needed), runs steps 2–3 below, and returns the plan path + the JSON below. Steps 1–2 below are what the
`ticket` / `pr` / `loom` jobs do. Its `provider_input.prFiles` non-empty → re-run (e) with that input; a
different provider is a report warning — the preflight provider stays binding.

The subagent gets: ticket GID + URL, mode, `testplan: yes|no|existing:<link>`, version + repo
WARNs, env, provider, `creds_ref`, run dir `RR/<gid>/`, `knowledge/product-orientation.md`. It never
opens a browser, never asks, never writes `.md` files and never writes E2E specs. It returns ONLY
the plan file path and this JSON:
```json
{"gid":"…","title":"…","mode":"ticket|feature","priority":"P0|P1|P2|P3|unknown","routed_model":"…",
 "run_dir":"…","loom_url":null,"pr_urls":[],"version":"4.2.14.0","version_basis":"…","env_base_url":"…","env_source":"…",
 "creds_ref":"default|ticket","detected_cell":{"edition":"…","engine":"spark|sql|unknown","provider":"databricks|snowflake|bigquery|prophecy_in_memory","basis":"…"},
 "context_slices":["editions/_shared.md","…"],"understanding":{"issue":"…","repro_steps":[],"fix":"…","how_to_verify":"…"},
 "expected_evidence":[{"fix_class":"…","artifact_kind":"…","locator":"…","expected_value":"…","broken_value":"…","source":"…"}],
 "preconditions":[{"what":"…","verified":"how | UNVERIFIED"}],"plan":"case-plan.json|plan.json","plan_rows":"plan-rows.json",
 "needs_harness":true,"testplan_xlsx":null,"bug_drafts":[],"kb_delta":null,"status":"ready|blocked","blocker":null,"blocker_detail":"…"}
```
`mode`, `priority`, `version`, `version_basis`, `fix_commits` = `checks/classify.mjs --task RR/<gid>/task.json` output, copied verbatim.
`detected_cell` edition/engine = `knowledge/editions/ROUTER.md`, first matching row. `blocker` ∈ `env_down | missing_creds | missing_link | low_confidence | preconditions` (`preconditions` = every case is blocked by the preconditions `blocked` map; `status: "blocked"`). `preconditions` = every
environment precondition the ticket needs (feature flag, cluster config, connection type,
bucket/encryption setup, version deployed) with how it was verified or `UNVERIFIED`. `kb_delta` =
genuinely new, source-grounded findings as a markdown string in the kb-merge block format
(`<!-- target: pitfalls.md -->` + `## <heading>  (added YYYY-MM-DD)` + body; several blocks
allowed) or `null`; the orchestrator saves a non-null one as `RR/<gid>/kb-delta-<gid>.md`.

**1 · Ingest.** Fetch task + stories. Across description and every comment: `loom_url` =
`https://(www\.)?loom\.com/share/[a-f0-9]+`; PRs = `https://github\.com/SimpleDataLabsInc/[^/\s]+/pull/\d+`
(all, incl. subtasks); env = first `https://[a-z0-9.-]+\.prophecy\.io` (base only). Stated creds,
local headless path only: write `RR/<gid>/creds.env` with the Write tool — literal `KEY=VALUE` lines
`VERIFY_EMAIL=…`, `VERIFY_PASSWORD=…`, `VERIFY_ENV_URL=…` (no quotes, no escaping; the scripts never
source it) — then `chmod 600 RR/<gid>/creds.env`. The password never goes into a shell command or
printed output; return only `creds_ref: "ticket"`. Jenkins: ignore ticket creds. Note screenshots
and whether the text describes the bug. Knowledge per `verify-fix:kb` §2: edition × engine via
`knowledge/editions/ROUTER.md`, exactly ≤3 slices (`_shared.md` + edition + engine; ambiguous →
`_shared.md` + `standard-others.md` + best guess); read `login.md`; grep `pitfalls.md` /
`navigation.md` for the feature area. Env probe: `curl -s -o /dev/null -w "%{http_code}" --max-time 10 <env>`;
non-2xx/3xx → `blocked: env_down` ("HTTP <code> for <env>"). No PR **and** no Loom, screenshot or
usable description → `blocked: missing_link`, skip 2–3. A missing PR alone is not a blocker.

**2 · Understand — code first, then Loom (order mandatory).**
- PR diff + tests first: `gh pr diff <pr> --patch > RR/<gid>/pr.diff`; `gh pr view <pr> --json
  title,body,files,baseRefName,headRefName`. Open only touched files in `.frontend-cache/`
  (test-ids, routes, components); map each hunk to the loaded slices and the signal taxonomy
  (`editions/_shared.md` §4); grep `e2e-tests/pageObjects/` + touched specs for the flow.
- Derive `expected_evidence` (≥1 for `ready`): what proves the fix and what the bug looked like.
- Loom whenever `loom_url` is set (never skip on remembered 403s — the script walks the auth
  waterfall): `e2e-tests/shell_scripts/skills/verify_fix/fetch-loom.sh <loom_url> RR/<gid>` →
  `keyframes.json`. A Haiku subagent gets only keyframe paths + timestamps and returns a 2–3 line
  summary; raw frames never enter this context. The Loom defines the repro flow: replicate its
  exact interaction, never a shallower check. Conflict with the code → lower confidence.
- No PR: understand from Loom + screenshots + description; mark evidence
  `source: "inferred from Loom/description"`.

**3 · Plan (cite-or-block) + confidence gate.** Scope = exact repro (`REPRO`) + every QA test-plan
row + corner cases: `existing:<link>` or `yes` → `verify-fix:testplan` ("When called by
verify-fix") writes `case-plan.json` + `plan-rows.json`; `no` → the same files from the ticket's own
QA steps (rows `TP-nn`); "only repro" → `plan.json` per `knowledge/plan.schema.md`. Case ids: `REPRO`, `TP-nn`
(same id as its plan row), `CC-nn`; `SETUP` is added only by §9 step 0. Case rules (same for every model):
- **Preconditions before steps.** `node <plugin_root>/checks/run-init.mjs preconditions --run-dir RR/<gid>` → `blocked`
  map. A case in it gets NO steps: `{case_id, covers, priority, blocked_needs: "<map value>", unexecutable: "<same value>"}`.
  Dry run: every precondition is `unverified`, so no steps are authored. `unexecutable: "tooling: <why>"` only for a case
  whose preconditions are met that no tool can drive. (`validate-plan.mjs` accepts a stepless case only with `unexecutable`;
  `checks/build-ledger.mjs` maps `blocked_needs` / `same_run_as` back.)
- **`REPRO` covers `[]`.** Repro = the same interaction as a plan row → that row's case is
  `{case_id:"TP-nn", covers:["TP-nn"], priority, same_run_as:"REPRO", unexecutable:"same_run_as REPRO"}`; N/M counts `TP-nn` only.
  Same interaction = same operation on the same object with the same data setup (e.g. ticket 1220859216990541: repro "S3 Source
  reads Parquet from an SSE-KMS bucket with use_role on" = TP-01 → `TP-01` `same_run_as: "REPRO"`). This form wins over the
  precondition form above (the verdict is the same: `same run as REPRO: <reason>`).
- **Corner cases** (`CC-nn`, `covers: []`, never in N/M): one per behaviour changed in `pr.diff` that no plan row covers, at most
  3, P0 behaviours first, each with `hunk: "<repo>:<path>:<line>"`; one needing infrastructure the plan rows do not need is
  left out (not blocked). No such behaviour → no `CC`.
- **Test data** the ticket does not give (bucket, object path, key) is a `test_data` precondition, name `<what>`, never a placeholder.
- **Priority** when the ticket's plan gives none: every `TP-nn` case is `P0`, every `CC-nn` case `P1`, `REPRO` `P0`.

Every selector is `INDEX:<test-id>` or `RAW:<locator>` + `selector_source:
"<path>:<line>"` (frontend checkout → `e2e-tests/pageObjects/` → index as cache); template-literal
ids: resolve, add to the index, use `INDEX:`; never invent a locator. Mutations use `name_template`
`verify-<gid>`. Harness-backed steps navigate via `{{HARNESS_PROJECT_ID}}`; the case plan sets
`harness`, and the return JSON sets `needs_harness: true`. No password in the plan — `creds_ref`
only. Validate: `node e2e-tests/shell_scripts/skills/verify_fix/validate-plan.mjs <plan> <plugin_root>/knowledge/selector-index.json`
— not `OK` → fix, or `blocked: low_confidence` with the validator's reason. Gate: start page, test
data, cited selectors, fixed-vs-broken, ≥1 capturable artifact — any "no" → `blocked:
low_confidence` naming the gap. Schema-browser / column-type parsing fixes (`getAllSchemas`,
`fromString`, `*Type.scala`): evidence must drill down — search the database in
`project-browser-search-input` (exact case), expand database → schema → table, column list renders
without `error-toast`. Top-level toast absence ≠ PASS.

## 1. Plan dirs

- Ticket mode, single plan: `RR/<gid>/plan.json` (one plan dir).
- Case plan (feature mode, or ticket mode with several cases): keep `RR/<gid>/case-plan.json`, and
  `node e2e-tests/shell_scripts/skills/verify_fix/lib/run-tools.mjs split RR/<gid>/case-plan.json RR` → `RR/<gid>__<case_id>/plan.json`
  (prints the plan count; it must equal `cases.length` minus the `unexecutable` cases, which get
  no plan dir and are merged as missing). Never put a `plan.json` in `RR/<gid>/` of a case-plan
  ticket — the fleet would run it as a plan.
- Every plan already passed `validate-plan.mjs` in Phase 3.

## 2. creds.env per plan dir

Do §1–§2 before the Phase 3.5 harness (§3). Every plan dir needs a `creds.env` (mode 0600) in the
one canonical literal format of `lib/creds.sh`: `KEY=VALUE` per line, value taken verbatim (no
quotes, no expansion) — the scripts parse it, never `source` it. Never write a password in a shell
command, `cat`, `echo` or log a `creds.env`:
- Default (`creds_ref: default`): `bash e2e-tests/shell_scripts/skills/verify_fix/write-creds.sh --env-url <env> [--record] <plan dir>...`
  resolves the login from the environment — shell env wins over `.env.local` (its empty
  `VERIFY_*=` stubs never shadow a real value); Jenkins also takes `EMAIL`/`PASSWORD`; a saved
  session (`VERIFY_STORAGE_STATE` file) is a usable login without a password. Prints the email or
  session name only. Exit 3 = no usable login, nothing written → local: the one ask, then re-run;
  Jenkins: the ticket is `blocked: missing_creds`. A ticket-named non-staging env without creds
  for it → same as no login. Log the email only.
- Ticket creds (`creds_ref: ticket`, local only): the Phases 1–3 subagent already wrote
  `RR/<gid>/creds.env` (Write tool, literal lines, `chmod 600`); `--from` parses it literally and
  re-emits the canonical file into each plan dir (works when the plan dir is `RR/<gid>` itself):
  `bash e2e-tests/shell_scripts/skills/verify_fix/write-creds.sh --from RR/<gid>/creds.env [--record] <plan dir>...`.
  Jenkins refuses `--from` (never creds from ticket text).
- `--record` adds `VERIFY_RECORD=1`: feature mode always; ticket mode when the routed model is
  Opus. On Jenkins an explicit job `RECORD=true|false` (`VERIFY_RECORD` 1|0) wins and nothing is
  written; the default `RECORD=auto` leaves `VERIFY_RECORD` empty, so `--record` decides there too.

## 3. Harness (Phase 3.5) — once per ticket, sequential, before the fleet

Only for tickets whose return JSON has `needs_harness: true` and provider
`databricks|snowflake|bigquery`. Other engines (Spark) → the plan must use a project named by the
ticket/KB, else the harness reports `unsupported` and its dependent cases are blocked. Run tickets
one after another (concurrent runs race on `addProject`), after §2:

`bash e2e-tests/shell_scripts/skills/verify_fix/run-harness.sh RR <gid> <provider>`

What it does (stubs: `LOGIN_CMD` / `HARNESS_CMD`; registry path: `HARNESS_REGISTRY`):
1. **Session:** with a password, at most one password login (driver `VERIFY_LOGIN_ONLY`) into
   `RR/.sessions/harness-<id>.json`, reused for the same identity's other tickets (a pre-saved
   session is ignored); without a password, the plan dir's `VERIFY_STORAGE_STATE` file. `RR/.sessions/` is removed by `run-fleet.sh` / `cleanup-run.sh` and
   never archived.
2. **Find or create** with `_verify-harness.spec.ts` (`HARNESS_TEAM_ID` passed through if set) →
   `RR/<gid>/harness.json` = `{project_id, project_name, pipeline_name, action, team_id}`
   (+ `blocker`, `detail`); `action` ∈ `reuse | create_pipeline | create_project_and_pipeline |
   unsupported`. Never deletes; an existing project is never recreated; a project the login cannot
   see counts as missing and is created in the user's own team.
3. **Success** (project id, no blocker): replaces `{{HARNESS_PROJECT_ID}}` in the ticket's
   `plan.json` files and records the harness with `run-tools.mjs registry-upsert` into
   `knowledge/harness-registry.json` (key gid, env, engine, team; local: stays uncommitted;
   Jenkins: lands in `kb-delta.patch`). Prints `run-harness: <gid> <action> project_id=<id>`.
4. **Blocked** (login failed → `missing_creds`, harness `blocker`, or no output → `harness_failed`;
   exit 4): every plan still holding the placeholder becomes `plan.blocked.json` with an
   INCONCLUSIVE `verdict.json` (`blocked: harness <blocker>`). The case is reported as not
   covered — never dropped. Cases without the placeholder still run.

**Live acceptance** (pitfalls.md "Harness live acceptance"): after `create_pipeline` /
`create_project_and_pipeline`, a case must show `vf_<gid>_pipe` opening in the SQL IDE (if none
navigates into it, add a `navigate` + `wait_selector` step citing the index), and the next run of
the ticket must report `reuse` with the same `project_id`. Anything else → harness defect in the
report.

## 4. Launch the fleet (once per run root)

`bash e2e-tests/shell_scripts/skills/verify_fix/run-fleet.sh RR`

Run it in the background and wait for its exit notification; do not poll logs. Concurrency is
`VERIFY_FIX_CONCURRENCY` from the environment (default 5). What it does: per identity
(`VERIFY_EMAIL|VERIFY_ENV_URL`, or the saved-session file): with a password, one preflight
password login; with no password, the `creds.env` `VERIFY_STORAGE_STATE` file → shared session
via `VERIFY_STORAGE_STATE` → drivers in parallel, started WITHOUT `VERIFY_PASSWORD` (a dead
session blocks that case as `missing_creds`; drivers never password-login in parallel). A failed preflight blocks that identity's plans:
INCONCLUSIVE `missing_creds` verdicts, not run. Afterwards it merges each `RR/<gid>/case-plan.json`
into `RR/<gid>/coverage.json` (`verdict`, `qualifier` N/M, `missing`, `failed`, `product_wait_ms`,
`overhead_ms`). Last line: `fleet done: <verdicts> / <plans>`.

## 5. Read results — JSON only

Per plan dir `verdict.json` (`verdict`, `verdict_basis`, `case_id`, `step_timings`, error);
per case-plan ticket `coverage.json`. Open at most one screenshot per FAIL, and the end of `driver.log`
(Read tool with an offset near the last ~40 lines) only when amending that case. Never load all screenshots or page dumps. The
evidence-ledger rules (HTTP 200 ≠ PASS, no artifact → INCONCLUSIVE, specific component not
full-page text) are enforced in `verdictEngine.ts` / `_verify-driver.spec.ts`.

## 6. Failure ladder (per failing or INCONCLUSIVE case)

Selector timeout, `UNRESOLVED_SELECTOR`, flow gap — climb, never jump to manual driving:
1. **Diagnose** from `verdict.json` error + one screenshot + the end of `driver.log` (Read tool).
2. **Bounded exploration** only when a selector or state is unknown: local claude-in-chrome, else
   Playwright MCP (missing → add `"playwright": {"command": "npx", "args": ["-y", "@playwright/mcp@0.0.83"]}`
   to `.mcp.json`, restart; Jenkins uses `<plugin_root>/jenkins/mcp.json`). Shares the ticket's **≤ 20 MCP calls** budget. First action: resize to
   1700×870. Screenshots only at evidence moments. A found locator must still be cited
   (index → pageObjects → `.frontend-cache/`).
3. **One amend-and-rerun cycle:** fix the plan (cited locator; chained `wait_selector` on the same
   selector to stack waits for long warehouse/dbt runs; missing steps), re-validate with
   `validate-plan.mjs`, then re-run all amended cases together:
   copy each amended plan dir (`plan.json` + `creds.env`) into a rerun root `RR-r1/` with
   repo-relative paths — `cp -R .verify-fix-runs/<runid>/<dir> .verify-fix-runs/<runid>-r1/` and
   `cp .verify-fix-runs/…` back (the allow-listed forms) →
   `bash e2e-tests/shell_scripts/skills/verify_fix/run-fleet.sh RR-r1` → copy `verdict.json`, screenshots and recording back → re-run
   `node e2e-tests/shell_scripts/skills/verify_fix/lib/run-tools.mjs merge RR <gid> RR/<gid>/case-plan.json` for case plans.
4. Still failing → remaining MCP budget may capture the evidence directly (recorded, cited in
   `verdict_basis`); otherwise **INCONCLUSIVE** with the precise gap ("selector X never visible
   after 1 amended plan + N MCP calls; needs <what>"). Never retry-loop; never abort the run.
A FAIL with a clean, evidenced repro of the bug is a result, not a driver failure — do not amend it away.

## 7. Recording

Record the complete execution — setup, every case, every read-back — never passwords (login
happens before recording starts).
- **Driver:** `VERIFY_RECORD=1` in `creds.env` → `<plan dir>/recording.webm` (1700×870) plus
  `screenshots/NN-<action>.png`; their mtimes are the cut points for Phase 5b.
- **Playwright MCP** (exploration or MCP-captured evidence), right after the post-auth anchor:
  `browser_run_code_unsafe` with
  `async (page) => { await page.screencast.start({ path: '<abs dir>/recording.webm', size: { width: 1700, height: 870 } }); await page.screencast.showActions(); return 'recording'; }`;
  before each case `page.screencast.showChapter('<CASE-ID>: <setup> → <expected>')`; at the end
  `showChapter('RESULT: …')`, wait 3 s, `page.screencast.stop()`. A later round → `recording2.webm`.
  Save `screenshots/NN-<CASEID>-<what>.png` at each evidence moment (log proof + read-back).
- **claude-in-chrome** (local): `gif_creator` per case, one case at a time: start → steps → stop →
  export; convert to MP4 with the ffmpeg line in `verify-fix:report` §5b (bugs: `verify-fix:file-asana` §5).

## 8. Cleanup

Always, at the end of every run — after the fleet and any rerun, and also when every ticket was
blocked before Phase 4 (`creds.env` and harness sessions may exist from §2–§3):
`bash e2e-tests/shell_scripts/skills/verify_fix/cleanup-run.sh RR` — refuses any root not inside
`.verify-fix-runs/`; deletes every `creds.env` and `.sessions/` under `RR` and `RR-r*` (never a saved session outside
them). Interactive MCP account switch = clear cookies / localStorage / sessionStorage and
hard-navigate to the base URL (`login.md`), never the logout button.

## 9. Chrome path (local executor)

The local default (`SKILL.md` Browser). No password, no `creds.env`, no harness script, no fleet.
Executor = the `verify-fix:executor` agent (`<plugin_root>/agents/executor.md`, model pinned); its
file is the full contract. **Never two agents in Chrome at once:** one executor per case group, groups
run one after another in the same tab group; the orchestrator itself does not drive the page meanwhile.

0. **Harness on the Chrome path** (before any group). Project / pipeline, first that applies:
   a. given by you or the ticket (`preflight.json` `resolved`, existence `exists`) → use it;
   b. none given and preflight found `vf_<gid>_<provider>` owned by the signed-in user (existence-checks §4 by name;
      existence `exists`) → reuse it (and `vf_<gid>_pipe` when §5 found it);
   c. existence `will_create` → the FIRST executor group is `["SETUP"]` (step 4, `batches: none`). The executor creates,
      through the UI wizard, project `vf_<gid>_<provider>` (SQL project, the preflight fabric, Prophecy-managed git) and
      pipeline `vf_<gid>_pipe`:
      - project: route `create_project` (`node <plugin_root>/checks/orb.mjs --route create_project --env <env_base>`),
        then the steps of `knowledge/navigation.md` "New SQL (P4A) project on staging: the full create-to-runnable path"
        (`databricks` as written; `snowflake` / `bigquery` / `prophecy_in_memory`: the same steps with that provider in
        `sql-provider-select`, per navigation.md "Create non-Databricks / fan-out SQL projects fast" UI-path bullet; Git step
        = "Prophecy Managed"; no Prophecy Managed option → blocked);
      - pipeline: in the new project's browser `project-browser-add-entity-button` → `entity-type-dropdown-item` with text
        `Pipeline` → `entity-create-dialog-name-input` = `vf_<gid>_pipe` → `entity-create-dialog-submit-button`
        (prophecy-frontend@440222287598 `frontend/core/src/pages/Sql/ProjectBrowser/index.tsx:228,351,391`,
        `EntityCreateDialog.tsx:702,908`; re-grep at the ticket version, cite what you find);
      - no cited steps for that provider (navigation.md section absent, or a test id not found at the ticket version) →
        `SETUP` is `blocked` with `blocked_needs: "no cited create-project steps for <provider>"`, and every case needing
        the harness is `blocked` with the same reason;
      - success → Write `RR/<gid>/harness.json` = `{"project":{"id":"<id from /metadata/sql/<id>>","name":"vf_<gid>_<provider>"},"pipeline":{"id":"<id or name>","name":"vf_<gid>_pipe"}}`;
        the ledger gets a `SETUP` case (`kind: setup`, no `testplan_rows`, evidence = the landing URL + a probe).
      Created assets are never deleted; the report's Harness line lists them.
   Later groups use `harness.json` (when present) instead of `preflight.json` for project / pipeline.
1. **Tab.** `tabs_context_mcp` → the tab on the env origin that preflight used → `tab_id`. Never sign in
   or out. Cases in the preconditions `blocked` map (Phase 0.7 step 4) are already in the ledger: leave them out of step 2.
   A case with `same_run_as` is never dispatched: append `{id, kind:"plan_row", testplan_rows:<covers>, steps:[], claims:[],
   evidence:[], same_run_as}` to the ledger now, unless the id is already there (`verdict.mjs` gives it the referenced case's result).
2. **Groups.** Write `RR/<gid>/cases-for-grouping.json` from the plan: one entry per executable case,
   `{"id":"<case_id>","kind":"repro"|"plan_row"|"corner","project":"<project>","pipeline":"<pipeline>","setup":["<to of the case's first navigate step>"]}`
   (project / pipeline names from `harness.json` when step 0 wrote it, else `preflight.json` `resolved`)
   (`REPRO` → `repro`, `CC-*` → `corner`, else `plan_row`; no navigate step → `"setup":[]`; a single `plan.json`
   = one case `REPRO`). Then
   `node <plugin_root>/checks/group-cases.mjs --cases RR/<gid>/cases-for-grouping.json`
   → `[["REPRO"],["TP-01","TP-02"],…]` — the repro group first, plan order inside a group.
3. **Batches** per group `<n>` (assert = a `read_dom` / `read_run_status` / `read_network` step; ≤ 8 steps per call):
   `node -e "import('./<plugin_root>/checks/group-cases.mjs').then(m=>{const p=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8'));const ids=process.argv[2].split(',');const cs=(p.cases||[{case_id:'REPRO',steps:p.steps}]).filter(c=>ids.includes(c.case_id)).map(c=>({id:c.case_id,steps:(c.steps||[]).map(s=>({...s,assert:/^read_/.test(s.action)}))}));require('fs').writeFileSync(process.argv[3],JSON.stringify(m.planBatches(cs,{maxStepsPerCall:8})))})" RR/<gid>/case-plan.json REPRO,TP-01 RR/<gid>/batches-<n>.json`
   (`plan.json` instead of `case-plan.json` for a single plan).
4. **Dispatch** groups in order (the `["SETUP"]` group of step 0c first, with `batches: none`), ONE Agent call per
   message, wait for its return before the next:
   Agent `verify-fix:executor`, prompt = `run_dir: RR/<gid>` · `group: [ids]` · `plan: <path>` ·
   `batches: RR/<gid>/batches-<n>.json` · `env_base` · `tab_id` · `preflight: RR/<gid>/preflight.json` ·
   `frontend: <roots["prophecy-frontend"] from node <plugin_root>/checks/roots.mjs>` · `record: true|false` (Video rule in `SKILL.md`).
5. **What the executor does** (summary of its contract):
   - navigates by orb route first (`node <plugin_root>/checks/orb.mjs --route <name> --param k=v --env <env_base>`),
     else `knowledge/navigation.md`, else the UI;
   - sends each batch as ONE `browser_batch` call (≤ 8 steps, a batch ends at each assertion);
   - ends an assertion batch with one `probeElement` call — `javascript_tool` with
     `(<contents of checks/probe-element.js>)({testId:'…'})`, the file Read and pasted verbatim, never
     retyped or abridged — instead of a screenshot;
   - follows `knowledge/element-claims.md` for every present / absent / scrollable / not scrollable / disabled
     claim and gates it with `node <plugin_root>/checks/element-claim.mjs --claim … --target … --source-cite … --probes …`
     (not ok → claim `UNVERIFIED`, case `blocked`; never from a screenshot);
   - reads the provider of the fabric the case used (`existence-checks.md` §3) → `RR/<gid>/used-provider.json`
     (`{"fabric":…,"provider":…|"unknown"}`), which the report passes as `--used-provider`;
   - screenshots only as evidence at assertion points (`save_to_disk`, copied to `RR/<gid>/shots/`, listed in
     the ledger), never as proof of absence;
   - appends its cases to `RR/<gid>/ledger.json` (`knowledge/ledger.schema.md`) and validates with
     `node <plugin_root>/checks/ledger.mjs --ledger RR/<gid>/ledger.json`;
   - records each case with `gif_creator` → `RR/<gid>/rec/<case>.mp4` when `record: true`;
   - returns ONLY `{group, cases:[{id, outcome|blocked_needs}], turns_used}` — no page dumps.
   Hard rules there: never signs in/out, never opens a second tab or window, never invents a selector
   (unknown → grep the frontend checkout at the ticket version and cite `path:line`, else `UNVERIFIED` →
   blocked), retries a failed step at most once, and a product failure is a `fail` result with evidence.
6. **Check the return.** Every id of the group present → next group. Missing ids or unparseable → re-dispatch
   that group once with only the missing ids; still missing → the orchestrator adds them to the ledger as
   `blocked_needs: "executor returned no result"` and validates the ledger.
7. A reproduced bug needs its MP4 (`verify-fix:file-asana` §5). A clean, evidenced repro of the bug is a
   `fail`, not a blocker.
8. **More than three tickets locally:** the preflight gate question also offers the headless fleet
   (`SKILL.md` Browser 4). Chosen → §1–§6 instead of this section.

## 10. Speed (detail)

Levers only — never fewer cases.
0. **Chrome path levers** (§0.A, §9): prep fan-out in one message with no browser; navigation by orb
   `ui/routes.yaml` deep links first; several steps per `browser_batch` call ending in one `probeElement`
   call; screenshots only as evidence; one case group per fresh executor context, groups in sequence;
   pinned models (`.claude/agents/`: understand `sonnet`, executor `sonnet`, reporter `haiku`; P1–P3
   judgement stays with the orchestrator's model).
   **Budget (bug ticket): ≤ 60 turns and ≤ 150k peak context** — targets reported, never a reason to cut,
   merge or skip a case. After the run, measure and put the JSON line in REPORT.md (Speed):
   (home-directory exception 1 of `SKILL.md` Guardrails: metric only)
   `ls "$HOME"/.claude/projects/*/"$CLAUDE_CODE_SESSION_ID".jsonl` → the session file, then
   `python3 e2e-tests/shell_scripts/skills/verify_fix/measure-run.py <session-jsonl> --subagents`
   (no file → "speed: not measured"). Also add each executor's `turns_used`.
1. **Plan once, then execute.** All cases go into the plan. Headless: the fleet runs them in
   parallel (`VERIFY_FIX_CONCURRENCY`, default 5). Browser MCP is for bounded exploration only:
   **≤ 20 MCP calls per ticket**, to find selectors the source and index lack.
2. **One amend-and-rerun cycle** per failing case, then bounded MCP, then `blocked` — never manual
   step-by-step driving of the headless path, never retry loops.
3. **Small contexts.** Understanding runs in fresh subagents; the orchestrator reads only
   `verdict.json` / `coverage.json` / `ledger.json` (+ one screenshot per FAIL) — never page dumps,
   logs or all screenshots. Targets as in item 0 (bug ticket ≤ 60 turns, ≤ 150k peak); a target,
   never a reason to cut a case.
4. **Video is a background step:** recordings per case; `build-walkthrough.py` runs once, in the
   background. No model-driven ffmpeg loops.
5. **Opus only for judgment** (understand, plan, verdict, bug write-up) at effort `medium`;
   execution needs no model on the headless path; reports and Asana formatting go to a cheaper model.
6. **Reuse, don't rebuild:** harness reuse, version-matched repo caches, existing understanding on
   re-runs (`missing_creds` / `env_down` → execute only; `low_confidence` → plan + execute;
   `missing_link` → understand + plan + execute).

## 11. Working directories and login guardrails

- Run root `RR` (gitignored): `<gid>/` (understanding, `pr.diff`, keyframes, `case-plan.json`,
  `plan-rows.json`, `preflight.json`, `ledger.json`, `coverage.json`, REPORT.md, video); plan dirs
  `<gid>/` or `<gid>__<case_id>/` (`plan.json`, `creds.env`, `verdict.json`, screenshots,
  `recording.webm`); `ACTIVE` / `BLOCKED.md` at the root.
- Gitignored: `.frontend-cache/` (repo caches), `.verify-fix-sessions/` (saved logins). KB
  `<plugin_root>/knowledge/` (+ `harness-registry.json`); test plans `testplans/sheets/`.
- **Cred fail-fast (headless):** login is proven by the shell's post-auth anchor (`login.md`), never
  `prophecyLogo`. Failed login → `missing_creds`. Parallel password logins lock accounts: password
  logins happen only in `run-harness.sh` and the fleet preflight, one at a time per identity.
