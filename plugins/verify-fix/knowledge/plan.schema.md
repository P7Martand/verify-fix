---
name: plan.schema
description: Contract for plan.json / case-plan.json: fields, closed step verbs, evidence rows, cite-or-block selector rule, validate-plan.mjs. Not for the evidence ledger (ledger.schema.md) or how to judge a case.
last_verified: qa_automation@e7b5412d6d 2026-11-24
---
# plan.json — human-readable contract

`plan.json` is the driver contract written by each prep subagent (Phases 1–3) and consumed by
Phase 4 (browser verification) and `validate-plan.mjs`. It lives at
`<run-dir>/plan.json` — one file per ticket.

**Passwords NEVER appear in this file.** Credentials are referenced by `creds_ref` only.

---

## Required top-level fields

| Field | Type | Description |
|---|---|---|
| `gid` | string | Asana task GID (numeric string). Used to GID-suffix mutation `name_template` values for collision safety. |
| `env_base_url` | string | Base URL of the target environment, e.g. `https://staging.cloud.prophecy.io`. No trailing slash, no path. |
| `creds_ref` | `"default"` \| `"ticket"` | Which credential set to use. `default` = the login the run resolved by the `resolveCreds` order in `lib/run-tools.mjs` (local: `VERIFY_*` env / `.env.local` → saved session → one ask; Jenkins: `VERIFY_*` → `EMAIL`/`PASSWORD` → `blocked: missing_creds`) — never a shared account; `ticket` = creds written in the ticket, local host only (the per-ticket subagent writes them to `<run-dir>/creds.env`). The raw password is NEVER stored here. |
| `edition` | string | Detected Prophecy edition: `standard`, `professional`, or `structured-finance`. |
| `engine` | string | Detected engine: `spark`, `sql`, or `unknown`. |
| `login` | object | Login configuration — must include `anchor` (string): the `data-test-id` of the post-auth success element (e.g. `vertical-nav-user-profile-button`). |
| `steps` | array | Ordered repro steps. See **Steps** below. |
| `evidence` | array (non-empty) | Expected artifacts that prove the fix. At least one entry required (`cite-or-block`). See **Evidence** below. |

## Optional top-level fields

| Field | Type | Description |
|---|---|---|
| `mutations` | array | Describes entities that will be created/mutated during verification. Each entry has `entity` (string) and `name_template` (string, must be GID-suffixed: `verify-<gid>`) for collision safety on concurrent same-account runs. |

---

## Steps

Each step is an object with an `action` field. The closed verb set is:

| `action` | Required extra fields | Notes |
|---|---|---|
| `navigate` | `to` (string path) | Navigate to a URL path relative to `env_base_url`. |
| `click` | `selector_ref` (selector ref) | Click a UI element identified by a selector reference. |
| `fill` | `selector_ref` (selector ref), `value` (string) | Type into an input. |
| `wait_network` | `url_glob` (string) | Wait for a network request matching the pattern. |
| `wait_selector` | `selector_ref` (selector ref) | Wait until an element is visible. |
| `read_network` | `url_glob` (string) | Read the response body of a matched network request. |
| `read_dom` | `selector_ref` (selector ref) | Read the text content of a DOM element. |
| `read_run_status` | `selector_ref` (selector ref) | Read a pipeline/job run status badge. |

Any action not in this set will be rejected by `validate-plan.mjs`.

`selector_ref` accepts `INDEX:<test-id>` or `RAW:<locator>`; a `RAW:` step must also carry `selector_source: "<path>:<line>"` (see Selector rule).

---

## Evidence

Each evidence entry describes one artifact that proves (or disproves) the fix:

| Field | Type | Description |
|---|---|---|
| `fix_class` | string | Category of the fix: `backend_api`, `error_handling`, `run`, `codegen`, `ui_render`, `edition_gating`, `harmonization`. |
| `artifact_kind` | string | Type of observable: `network_response`, `error_code`, `run_status`, `dom_element`, `ws_event`. Note: `ws_event` capture is not implemented in the v1 driver — a plan relying solely on a `ws_event` row will be INCONCLUSIVE. Prefer `network_response`/`run_status`/`dom_element`. |
| `locator` | string | For `dom_element` and `run_status`: an `INDEX:<test-id>` or `RAW:<locator>` reference; `RAW:` requires a sibling `selector_source`. For `network_response`/`error_code`/`ws_event`: a route path or event name. |
| `expected_value` | string | What "fixed" looks like (e.g. `"Succeeded"`, `"200"`, element text). |
| `broken_value` | string | What the bug looked like (e.g. `"Failed"`, `"404"`). |
| `source` | string | Where this artifact was identified: `pr.diff@<file>:<line>`, `inferred from Loom/description`, etc. |
| `selector_source` | string | Required iff locator is RAW: — "<repo-relative-path>:<line>" citation (distinct from source, which cites the artifact's provenance). |

---

## Selector rule — cite-or-block (`INDEX:` preferred, `RAW:` cited)

Every selector in a plan must have a **verifiable source** — either an index key or a
file:line citation. A locator with no source is hallucination and is rejected.

Two valid forms, in priority order:

1. **`INDEX:<test-id>`** (preferred) — `<test-id>` must exist as a key in
   `knowledge/selector-index.json#/test_ids`. Resolves to `[data-test-id="<test-id>"]`.
2. **`RAW:<playwright-locator>`** — any locator Playwright accepts natively
   (`//xpath`, `xpath=//xpath`, CSS, `[aria-label='...']`). REQUIRES a sibling field
   **`selector_source`** on the same object: `"<repo-relative-path>:<line>"` pointing at the
   real source the locator was copied from. Allowed source roots: `e2e-tests/` (page objects)
   and `.frontend-cache/` (prophecy-frontend). The validator checks the cited FILE literally
   contains the locator (quotes `'"` ` normalized, backslashes stripped, whitespace collapsed;
   a leading `xpath=` prefix is ignored; minimum 8 significant chars). The line number is
   advisory — containment is checked against the whole file.

Source priority when building a plan: (a) selector-index test_ids → (b) `e2e-tests/pageObjects/`
locators → (c) reading `.frontend-cache/prophecy-frontend` source. NEVER invent a locator.

- A raw locator **without** `selector_source` is rejected.
- A test-id built from a **template literal** in frontend source (e.g.
  `` `graph-${type}-run-button` ``) cannot pass the RAW containment check — resolve it, add
  the resolved key to `selector-index.json` manually, then use `INDEX:` (existing escape
  hatch; see pitfalls.md "graph-pipeline-run-button").
- `login.anchor` stays **index-only** (login anchors ARE test-ids and login is shared by
  every plan, so it keeps the strictest grounding).
- If no cited selector can be produced → `blocked:low_confidence` with detail
  `"selector not in index / not citable: <desc>"`. NEVER write an uncited locator.
- NEVER write passwords or secrets into `plan.json`.

This mirrors `selectorResolve.ts` (accepts `INDEX:`/`RAW:`, rejects everything else) and
`validate-plan.mjs` (additionally verifies the `RAW:` citation).

---

## Case plan (feature mode)

A feature's test plan is authored as ONE case plan; `run-tools.mjs split` turns it into one
`plan.json` per case so the driver fleet runs cases in parallel, then `run-tools.mjs merge`
folds the per-case `verdict.json` files into an N/M coverage result.

```json
{ "gid": "…", "env_base_url": "…", "creds_ref": "default", "edition": "…", "engine": "sql",
  "login": { "anchor": "<index test-id>" },
  "harness": { "project": "vf_<gid>_<engine>", "pipeline": "vf_<gid>_pipe" },
  "testplan_rows": ["TP-01", "TP-02"],
  "cases": [ { "case_id": "REPRO", "covers": [], "priority": "P0", "steps": [], "evidence": [] },
             { "case_id": "TP-01", "covers": ["TP-01"], "priority": "P0", "steps": [], "evidence": [] },
             { "case_id": "TP-02", "covers": ["TP-02"], "priority": "P0", "steps": [], "evidence": [] } ] }
```

- Shared fields (`gid, env_base_url, creds_ref, edition, engine, login, harness?, testplan_rows`) are copied into every case plan; each case adds `case_id, covers, priority (P0|P1|P2), steps, evidence`.
- **Harness names:** headless driver (`run-harness.sh`) uses the rule above (`vf_<gid>_<engine>`); on the Chrome path (no `run-harness.sh`) the names are `vf_<gid>_<provider>` (project) and `vf_<gid>_pipe` (pipeline), everywhere (preflight, executor, `harness.json`).
- `case_id` becomes the plan dir name `<gid>__<case_id>`: it must match `^[A-Za-z0-9_.-]+$` and contain no `..` (validator-enforced; also on a single plan that carries one).
- **Undrivable row:** a case with `"unexecutable": "<reason>"` (non-empty) needs no `steps`/`evidence` — e.g. a Manual-only row the driver truly cannot exercise. It still `covers` its rows (never dropped), but `split` writes no plan for it and `merge` always lists it in `missing` and in `unexecutable: [{case_id, reason}]`, so the ticket can never be PASS: `{ "case_id": "TP-09", "covers": ["TP-09"], "priority": "P2", "unexecutable": "needs a printed PDF check" }`.
- Every `testplan_rows` entry must appear in some case's `covers`; otherwise validation fails with `uncovered test-plan rows: …`. Never drop a row.
- `split <case-plan.json> <run-root>` writes `<run-root>/<gid>__<case_id>/plan.json` for every executable case and prints that count (= cases minus unexecutable ones).
- `merge <run-root> <gid> <case-plan.json>` reads `<run-root>/<gid>__<case_id>/verdict.json` and writes `<run-root>/<gid>/coverage.json` (`verdict, covered, total, qualifier "N/M", missing, failed, unexecutable, product_wait_ms, overhead_ms`). Any FAIL → FAIL; else any missing/unreadable/INCONCLUSIVE/unexecutable case → INCONCLUSIVE; PASS only when every case is PASS. `total` counts every case, unexecutable ones included.
- `validate-plan.mjs` accepts a case plan (detected by `cases[]`) and applies the single-plan step/evidence/selector rules to each case. Fixtures: `fixtures/case-plan.json`, `fixtures/case-plan-uncovered.json`.

---

## Validation

Run before marking any ticket `ready`:

```bash
node e2e-tests/shell_scripts/skills/verify_fix/validate-plan.mjs <run-dir>/plan.json \
     <plugin_root>/knowledge/selector-index.json
```

Output `OK` → proceed. Output `INVALID: <reason>` (exit 1) → `blocked:low_confidence`.

---

## Worked example (`golden-plan.json`)

```json
{
  "gid": "1214931261216326",
  "env_base_url": "https://staging.cloud.prophecy.io",
  "creds_ref": "default",
  "edition": "professional",
  "engine": "sql",
  "login": { "anchor": "vertical-nav-user-profile-button" },
  "steps": [
    { "action": "navigate", "to": "/sql/abc" },
    { "action": "click", "selector_ref": "INDEX:graph-pipeline-run-button" }
  ],
  "evidence": [
    { "fix_class": "run", "artifact_kind": "run_status",
      "locator": "RAW://*[@data-test-id='side-nav-logout-button']",
      "selector_source": "e2e-tests/pageObjects/home.ts:568",
      "expected_value": "Succeeded", "broken_value": "Failed", "source": "pr.diff@x:1" }
  ],
  "mutations": [ { "entity": "project", "name_template": "verify-1214931261216326" } ]
}
```

Note: `mutations[0].name_template` is `verify-<gid>` — the GID suffix ensures concurrent
same-account runs on the same env never collide on entity names.
