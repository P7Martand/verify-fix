---
name: ledger.schema
description: Shape of <run-dir>/ledger.json, the evidence ledger the verdict is computed from by checks/verdict.mjs.
last_verified: qa_automation@85fb68f92d 2026-11-26
---
# ledger.json

One file per run at `<run-dir>/ledger.json`. The executor appends cases and evidence as it goes.
The verdict is computed by `node <plugin_root>/checks/verdict.mjs --ledger <file> --plan-rows auto --roots auto --run-dir <dir> --wanted-provider p --used-provider p`
(writes `ticket-verdict.json` next to the ledger), never written by hand. Shape check:
`node <plugin_root>/checks/ledger.mjs --ledger <file>`. Source cites check:
`node <plugin_root>/checks/check-citations.mjs --ledger <file> --roots auto`.

## Fields
- `gid`: Asana ticket gid.
- `cases[]`:
  - `id`: unique within the ledger. One scheme everywhere: `REPRO` (the exact repro), `TP-nn` (one case per
    plan row, same id as its row), `CC-nn` (corner case), `SETUP` (harness creation on the Chrome path).
  - `kind`: `repro` (the ticket's exact repro; exactly one expected) | `plan_row` | `corner` | `setup`. The id fixes the kind:
    `REPRO` ⇔ `repro`, `TP-nn` ⇔ `plan_row`, `CC-nn` ⇔ `corner`, `SETUP` ⇔ `setup`; any other id or pair is a validation error.
  - `testplan_rows[]`: plan row ids this case covers (e.g. `TP-01`). A plan row with no case is listed as missing and the verdict cannot be plain PASS.
    `REPRO`'s `testplan_rows` is always `[]` (validation error otherwise); N/M counts only `TP-nn` cases.
  - `same_run_as`: optional case id. The repro is the same interaction as a plan row → `REPRO` runs once and the `TP`
    case records `same_run_as: "REPRO"` with `steps: []`, `evidence: []`: it takes that case's evidence, claims and
    result; that case not `pass` → this case gets the same verdict (`same run as REPRO: <reason>`). One level, no chains.
  - `steps[]`: what was done, in order.
  - `claims[]`: `{claim, target, probes[], sourceCite}`. `target` is required: a string (= testId) or `{testId?, text?, css?}` with at least one non-empty; it is passed to `claimAllowed`, and an `absent` claim only counts probes whose echoed `query` matches it. `claim` in `present|absent|scrollable|not_scrollable|disabled`. Each is gated by `claimAllowed` (element-claim.mjs): needs probe evidence and a source cite. Cite format `<alias>:<path>[:<line>]`, alias in `prophecy-frontend|prophecy|prophecy-orchestrate|orb-knowledge|qa_automation`, or a bare repo-relative path. `sourceCite: "UNVERIFIED"` or `unverified: true` on the claim blocks the case.
  - `evidence[]`: `{kind, path}` or `{kind, value}` (`screenshot`, `network`, `dom`, `cite`, ...). An entry counts only with non-empty `kind` and non-empty `path` or `value`; no qualifying evidence blocks the case. A `pass` needs at least one `path` entry or one claim that passes `claimAllowed`; `{kind, value}` entries are context only (`no file evidence or passing claim (value-only)`). A `path` must exist inside the run dir (`--run-dir`, default the ledger's dir) and not escape it; a missing file blocks (`evidence missing: <path>`).
  - `result`: `{outcome: 'pass'|'fail', expected, actual}`, what the executor observed. No result blocks the case.
  - `blocked_needs`: what the case needed and lacked. Sets `blocked`.
  - `skipped_reason`: user-approved skip. Sets `skipped`.
  - `bug_gid`: linked filed bug. Makes the case `fail` regardless of outcome. Set only through `annotations.json` (below).
- `blocked_needs` / `skipped_reason` / `bug_gid` added after the run (filed bug, user-approved skip) go to annotations, never into `ledger.json` by hand.

## Rules
- Case verdict: `fail` (bug_gid, or outcome fail) > `skipped` > `blocked` > `pass`. Blocked is never fail.
- Ticket verdict: `FAIL` if any case fails; else `BLOCKED` if the repro case is missing or not pass; else `PASS`.
- Rendered: `PASS` only when covered == total and no provider qualifier; else `PASS (partial N/M)` and/or `PASS (different provider: X)`.
- A blocked or skipped non-repro case does not block the ticket; it lowers `covered`.
- Ledger must validate (unique ids, at most one `repro`, `repro` covers no row, `same_run_as` names another case that has none); the verdict CLI exits 2 otherwise. `--plan-rows` is required: `auto` = `<run-dir>/plan-rows.json`; a `case-plan.json` there must list the same rows (else exit 2 `plan rows mismatch`); `[]` renders `PASS (no plan rows)` and is refused when `case-plan.json` has `TP` cases.
- `--roots auto` always: a case with a bad citation is blocked (`bad citation: <cite>`); unchecked ones (no root) are listed as `unchecked_citations`. Without `--roots` every citation is listed as unchecked.
- `preconditions.json` next to the ledger: a case in `needed_by` of a `not_met` / `unverified` entry is blocked whatever its outcome.
- Driver runs: `fromDriverVerdict(verdict.json)` maps `PASS|FAIL|INCONCLUSIVE` to a case (`pass|fail|blocked`); PASS needs a screenshot/artifact path, else blocked; no `case_id` throws.

## Example
```json
{
  "gid": "1200000000000001",
  "cases": [
    {
      "id": "REPRO",
      "testplan_rows": [],
      "kind": "repro",
      "steps": ["open pipeline", "click Run", "read status badge"],
      "claims": [
        {
          "claim": "present",
          "target": { "testId": "run-status-badge" },
          "probes": [{ "found": true, "visible": true, "query": { "testId": "run-status-badge", "text": null, "css": null } }],
          "sourceCite": "prophecy-frontend:src/run/StatusBadge.tsx:12"
        }
      ],
      "evidence": [{ "kind": "screenshot", "path": "shots/REPRO-1.png" }],
      "result": { "outcome": "pass", "expected": "badge shows Success", "actual": "badge shows Success" }
    },
    { "id": "TP-01", "testplan_rows": ["TP-01"], "kind": "plan_row", "same_run_as": "REPRO", "steps": [], "claims": [], "evidence": [] },
    {
      "id": "TP-02",
      "testplan_rows": ["TP-02"],
      "kind": "plan_row",
      "steps": ["open Run History"],
      "claims": [],
      "evidence": [{ "kind": "screenshot", "path": "shots/TP-02-1.png" }],
      "blocked_needs": "second user account"
    }
  ]
}
```
With plan rows `["TP-01","TP-02"]`: `REPRO` passes, so `TP-01` (`same_run_as: "REPRO"`) passes, `TP-02` is blocked, so covered 1/2 and the verdict renders `PASS (partial 1/2)`.

## annotations.json (sibling file; applied over the ledger, annotation wins)
`<run-dir>/annotations.json` = `{"<case id>": {"bug_gid"?, "blocked_needs"?, "skipped_reason"?}}`, written only by
`node <plugin_root>/checks/run-init.mjs annotate --run-dir <run-dir> --case <id> [--bug-gid g] [--blocked-needs t] [--skipped-reason t]`.
`verdict.mjs` and `build-ledger.mjs` both apply it, so a rebuilt ledger never drops a filed bug; an unknown case or key → exit 2.
`verdict.mjs` writes its result to `<run-dir>/ticket-verdict.json` (`--out` overrides); never written by hand.

## preconditions.json (sibling file, not read by `validateLedger`)
`<run-dir>/preconditions.json` — environment preconditions, written by preflight step 3 from the ticket + PR:
```json
[{"kind":"env_flag","name":"ENABLE_X=on on orchestrate","needed_states":["on","off"],"needed_by":["REPRO","TP-01"],"how_checked":"team settings page, toggle state","result":"verified","evidence":"toggle on (shots/pre-1.png)"},
 {"kind":"fix_deployed","name":"prophecy-orchestrate#2989 on orchestrator","needed_by":["TP-02"],"how_checked":"/release is the app build only; no kubectl context","result":"unverified","evidence":"none"}]
```
- `kind` ∈ `fix_deployed | env_flag | test_data | connection | account_access`; `name` template per kind:
  `fix_deployed`: `<repo>#<pr> on <service>`; `env_flag`: `<ENV_VAR>=<value> on <service>`; `test_data`: `<what>`;
  `connection`: `<kind> on <fabric>`; `account_access`: `<what>`. One entry per distinct thing (duplicate names rejected);
  a flag needed in two states is one entry with `needed_states: ["on","off"]`. `run-init.mjs preconditions` enforces it.
  `fix_deployed` names the commit on the target env's release branch (`classify.mjs` `fix_commits`), never the main SHA.
- `result`: `verified` | `unverified` | `not_met`. Every case in `needed_by` of an `unverified` / `not_met` entry is
  written to the ledger as `blocked_needs: "precondition <unverified|not met>: <name>"` before any browser step, and
  `verdict.mjs` blocks it with that reason whatever the ledger says. A `needed_states` flag: `needed_by` may name the
  state, `"TP-03@on"`; the simple form blocks the whole case (`… (state on; whole case blocked)`).
- Check + print: `node <plugin_root>/checks/run-init.mjs preconditions --run-dir <run-dir>` → `{errors, blocked:{case:reason}, block}`;
  exit 1 on a bad shape. `block` is printed under the preflight table.
