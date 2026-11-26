---
name: preflight
description: Use before validating an Asana ticket on the Prophecy web app, or on its own when asked "what env / login / fabric / project will this run use?". Resolves env, login, team, provider, fabric, project, pipeline, version, browser from your message, the ticket and defaults, checks each exists on the live app, records environment preconditions, prints the table, and stops or asks when a value is defaulted, picked, missing or about to be created. Not for running the validation itself.
user-invocable: true
allowed-tools:
  - Read
  - Write
  - Bash(node *)
  - Bash(bash *)
  - Bash(git *)
  - Bash(kubectl *)
  - AskUserQuestion
---

# verify-fix preflight

`<plugin_root>` = `${CLAUDE_PLUGIN_ROOT}` (this plugin's install dir). Commands run from the qa_automation repo root; pass `plugin_root` in every subagent prompt.

Shows what a run will use, where each value came from, whether it exists. Runs before any
validation, once per ticket. The gate asks only when a value is defaulted, picked, missing or about to be created.

Paths are relative to the repo root. `C` = `<plugin_root>/checks` (scripts `checks/run-init.mjs`,
`checks/classify.mjs`, `checks/resolve-config.mjs`, `checks/gate.mjs`, `checks/roots.mjs`). `<run-dir>` = `RR/<gid>`
(`RR` = `.verify-fix-runs/<runid>`). Precedence: you (run message) > ticket > default. Provider rules:
`verify-fix` SKILL.md Provider. Local = Chrome via claude-in-chrome, already signed in; the skill never
signs in or out and never types a password. Jenkins = headless driver, never asks.

## Steps

1. **Collect partials.**
   a. Run dir first. Inside verify-fix the orchestrator already ran `node C/run-init.mjs init --gid <gid>…` (prints
      `{runid, rr, dirs}`). Standalone: run that command yourself; `<run-dir>` = the printed dir for the gid, and write
      `<run-dir>/task.json` (task + comments + subtasks with notes/comments; verify-fix Phase 0.5 already did).
   b. Write both partials with ONE command (never by hand):
      `node C/run-init.mjs partials --run-dir <run-dir> --user '<json>' --ticket '<json>'` → `pf-user.json`, `pf-ticket.json`.
      Allowed keys, values strings only: `env login team provider fabric project pipeline version browser mode testplan`.
      A key you do not have is left out (`null`/`""` are dropped). Unknown key or non-string → exit 2; fix and re-run.
      Which file holds a key (one rule, no judgement):
      | file | keys | source |
      |---|---|---|
      | `--user` → `pf-user.json` | `browser` `env` `login` `provider` `fabric` `project` `pipeline` `team` | only what the run message states; "Chrome session" in the message = `"browser":"chrome"`; nothing stated → `'{}'` |
      | `--ticket` → `pf-ticket.json` | `mode` `testplan` `version` `provider` | derived from the ticket, from `node C/classify.mjs --task <run-dir>/task.json`: `mode` = its `mode`, `version` = its `version` (omitted when null; never the "Prophecy Version" field), `testplan` per verify-fix Phase 0.5, `provider` from the Provider script |
      A `mode` in the run message (`--mode`) goes in `--user`. `env`, `project`, `pipeline`, `fabric` the ticket itself states go in `--ticket`.
      Example: run message "verify on staging as +test in project https://staging.cloud.prophecy.io/metadata/ide/100771, databricks, Chrome session" →
      `--user '{"browser":"chrome","env":"https://staging.cloud.prophecy.io","login":"+test","project":"https://staging.cloud.prophecy.io/metadata/ide/100771","provider":"databricks"}'`;
      ticket example `--ticket '{"version":"4.2.14.0","provider":"snowflake","mode":"ticket"}'`.
      - `login`: write the account exactly as the run message names it. No `@` = an alias (e.g. `+test`); step 3 matches it.
      - Provider not determinable → `"provider":"unknown"` (gate: ask locally / block on Jenkins).
      - File-source tickets (S3, SFTP, ...): the connection is not a resolver key; note its name or kind for step 3.
      - Never copy a value from memory, a home dir or another run. Never fill a gap with a guess.
2. **Resolve.** `node C/resolve-config.mjs --user <run-dir>/pf-user.json --ticket <run-dir>/pf-ticket.json --host <local|jenkins> [--picked <run-dir>/picked.json] > <run-dir>/resolved.json`
   (`--picked` only once `picked.json` exists). Output `{resolved, table}`; keep the whole file.
3. **Sources, existence, picks, preconditions.**
   a. **Repos at the ticket's version** (once per version; the orchestrator's Phase 0.6 is this step):
      - Ticket states a version → `--version <ticket version>`; no version in the ticket → omit `--version`
        (the script falls back to the env's `/release`, then the default branch, each with a WARN line).
      - Plain checkout: `bash e2e-tests/shell_scripts/skills/verify_fix/ensure-repos.sh [--version <v>] --env-url <env>`.
      - In a git worktree (`git rev-parse --git-common-dir` is not `.git`) run it from the main checkout:
        `MAIN=$(cd "$(git rev-parse --git-common-dir)/.." && pwd); bash "$MAIN"/e2e-tests/shell_scripts/skills/verify_fix/ensure-repos.sh [--version <v>] --env-url <env>`;
        if that script is absent there (older branch), per repo:
        `git -C "$MAIN/.frontend-cache/<repo>" fetch origin <branch> && git -C "$MAIN/.frontend-cache/<repo>" checkout -B <branch> FETCH_HEAD`
        (`<branch>` = `node e2e-tests/shell_scripts/skills/verify_fix/lib/run-tools.mjs release-branch <v>`).
      - The checkout dirs: `node C/roots.mjs` → `roots["prophecy-frontend"]` etc. (resolves the main checkout's cache).
      - A cache repo with local modifications refuses the checkout: never stash, reset or discard there. Record
        `WARN <repo>: checkout blocked by local changes, citing <sha> (<branch>)` (`git -C <dir> rev-parse --short=12 HEAD`,
        `git -C <dir> branch --show-current`); every cite into that repo carries that SHA, and the report's
        Assumptions lists "frontend source is <branch>, ticket is <version>".
      - Copy every `WARN` line into the report.
   b. **Existence.** Read `<plugin_root>/knowledge/verification-recipes/existence-checks.md` and re-read each
      cited query in the checkout; use the text found there, not the recipe's. Local: run from the Chrome tab on the env
      origin (`javascript_tool`). Jenkins: no Chrome; `unchecked` unless the driver supplied a result (browser = `exists`).
      Record with `node C/run-init.mjs existence --run-dir <run-dir> --set <key>=<value>…` (merges; never hand-write
      `existence.json`). Values: `exists | missing | will_create | unchecked` only. Keys and what decides them:
      | key | check (existence-checks.md) |
      |---|---|
      | `env`, `login` | §1 whoami; then `node C/run-init.mjs login --run-dir <run-dir> --live <email>` → `match` / `alias_match` (partial + `resolved.json` rewritten to the live email, source `you`) / `conflict` (gate asks) / `none` |
      | `team` | §2 |
      | `provider`, `fabric` | §3 (a fabric of another provider = `missing`) |
      | `connection` | §3b, file-source tickets only, UI check |
      | `project` | §4; none given → `vf_<gid>_<provider>` by name → found `exists` (reuse) / not found `will_create` |
      | `pipeline` | §5; none given → `vf_<gid>_pipe` in that project → `exists` / `will_create` |
      | `version` | §6 `/release` vs the ticket's version: `exists` / `missing` (fix not deployed) / `unchecked`. First `node C/classify.mjs --task <run-dir>/task.json --release <the /release value>`; a different `version` → re-run 1b with it, then step 2 |
      | `browser` | §6b: Chrome connected `exists`, else `missing` |
      Example: `node C/run-init.mjs existence --run-dir <run-dir> --set env=exists --set login=exists --set team=exists --set provider=exists --set fabric=exists --set project=will_create --set pipeline=will_create --set version=exists --set browser=exists`.
      A project or pipeline with a null value always gets a value (`will_create` when none is reused) — never left out
      (live runs; a dry run writes `unchecked` here too).
      A check you cannot source or that errors = `unchecked`. Never assume `exists`. `verify-fix --dry-run`: no browser
      call; `node C/run-init.mjs existence --run-dir <run-dir> --dry-run [--set connection=unchecked]` (connection: file-source
      tickets) writes `unchecked` for every key, no exception — not even `will_create` for a null project/pipeline; step 6
      asks nothing (the orchestrator stops after planning).
   c. **Picks.** A default the check chose a concrete value for (the fabric for the provider, the personal team's real
      name) → `node C/run-init.mjs picked --run-dir <run-dir> --set fabric=<name> --rule "fabric=<rule>"` (pick rule:
      existence-checks.md §3), then re-run step 2 with `--picked`, then the `login` command of 3b again (step 2
      rewrites `resolved.json`; `login` re-applies a conflict).
   d. **Preconditions.** Write `<run-dir>/preconditions.json` with the Write tool (shape: `knowledge/ledger.schema.md`
      "preconditions.json"): one entry per environment precondition the ticket + PR need — feature flags, env vars
      (e.g. a connector mode switch), bucket/encryption setup, the deployed version containing the fix commit. For a fix
      in a service other than the prophecy app (orchestrator, knowledge graph): `unverified` unless its image/commit is
      confirmed (existence-checks.md §6, kubectl read-only with explicit `--context`; else it goes into the one question).
      Test data the ticket does not give (bucket, object path, key, connection) is a `test_data` precondition, name
      `<what>` (`unverified` until found on the env) — never an invented placeholder. `needed_by` = case ids
      (`REPRO`, `TP-nn`, `CC-nn`). None → `[]`.
      Each entry has `kind` ∈ `fix_deployed | env_flag | test_data | connection | account_access` and a `name` in the kind's
      template: `fix_deployed`: `<repo>#<pr> on <service>`; `env_flag`: `<ENV_VAR>=<value> on <service>`;
      `test_data`: `<what>`; `connection`: `<kind> on <fabric>`. One entry per distinct thing; a flag needed in two states is
      ONE entry with `needed_states: ["on","off"]` (`needed_by` may name a state, `"TP-03@on"`). A `fix_deployed` entry's `how_checked`/`evidence` names the commit on the TARGET
      ENV's release branch (`fix_commits[]` of `C/classify.mjs`, the entry whose `branch` is the env's `releases/vX.Y.Z`),
      never the main-branch SHA: a cherry-pick has its own SHA. `sha:null` → say so, do not conclude "not an ancestor". Check: `node C/run-init.mjs preconditions --run-dir <run-dir>` → `{errors, blocked, block}`; exit 1 → fix.
   e. Every call made → `<run-dir>/queries.json` = `[{name, source: "<repo path>:<line>"}]` (Write tool; none → leave it out).
4. **Gate.** `node C/gate.mjs --resolved <run-dir>/resolved.json --existence <run-dir>/existence.json --host <local|jenkins>`
   prints `{action, reasons}`.
   | Condition | local | jenkins |
   |---|---|---|
   | `missing` on a `you`/`ticket` value; `version` `missing` (fix not deployed) | `stop` | `block` |
   | `missing` on a default | `ask` | `block` |
   | any `default` or picked default (not browser/mode/testplan), `will_create`, `conflict`, `unchecked` (a null value too: `<key> not set and unchecked`), `browser` `missing` | `ask` | `proceed`, reasons listed (browser `missing`: `block`) |
   | none of the above | `proceed`, no question | `proceed` |
5. **Print.** Re-run the step 2 command with `--existence <run-dir>/existence.json` (and `--picked` if present) and
   print its `table` field unchanged, then the gate `reasons`, then the connection line: the ticket names a connection →
   `Connection  <name>  <existence>  <source>`; it names only a kind (S3, SFTP) → `Connection  <kind> (kind only)  <existence>  ticket`;
   it names nothing → no line. Then the `block` from step 3d (`Preconditions` …) unchanged.
   `preflight.json` is written by a command, never by hand: `node C/run-init.mjs preflight --run-dir <run-dir> [--dry-run]` →
   `{resolved, existence, picked, preconditions, decision, checked_at, queries, dry_run}` (`resolved` from `resolved.json`,
   the gate's input with any login conflict; `decision` = `gate.mjs` on it; `queries` from `queries.json`, else `[]`).
   Cases listed in the step 3d `blocked` map are `blocked` with that reason before any browser step
   (`verify-fix` Phase 0.7 writes them to the ledger).
6. **Act on `decision.action`.**
   - `proceed` — continue the run. No question.
   - `ask` (local) — exactly ONE question: "Proceed with these, or tell me what to change". No other
     question, no options menu. In a multi-ticket run the orchestrator asks it once for all tickets
     (Phase 0.7, adds "(name the ticket)"); this skill then asks nothing. Yes = continue. A change = re-run
     step 1b with it in `--user`, then steps 2–5; the change wins over the ticket.
   - `stop` (local) — print the reasons; do not run (multi-ticket run: this ticket is excluded and
     reported, the others continue; no waiting). Login missing:
     "sign in to <env> in Chrome, then say continue"; on "continue" re-run from step 3. Any other missing value: say what is missing and
     wait for the user's replacement (step 1b `--user`, then steps 2–5). Never substitute a
     different project, pipeline, fabric or provider on your own.
   - `block` (jenkins) — no question. Report each reason as a blocker; verdict blocked, not fail.
   Jenkins prints the table and the reasons and never asks.

## Rules
- Decisions never read the user's home directory, memory or personal skills. Two exceptions only: (1) `measure-run.py` reading the session transcript (metric only); (2) the executor collecting a `gif_creator` download from the browser's download folder into the run dir.
- No account email or password is written to a skill file; the login row shows what the app returns.
- A value from you is never overridden by the ticket; a ticket/you conflict is shown in the table
  and forces the one question locally.
- Standalone use ("what will this run use?"): do steps 1-5 and stop; no run follows.
