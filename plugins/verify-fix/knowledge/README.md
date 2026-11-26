# Knowledge base — `/verify-fix`

This directory is the skill's long-term memory. It is checked into the `qa_automation` repo,
so the whole team shares one growing notebook. `/verify-fix` **pulls this directory at the
start of every run** (so you read the team's latest) and **appends new findings at the end**.

The skill never commits or pushes on its own — after a run it edits these files locally and
reminds you to `git add/commit/push` the `knowledge/` directory. Sharing happens when you
commit. Pull at start, write at end, you decide when to share.

## Files

- `product-orientation.md` — what Prophecy is, the top-level UI areas, which page-object
  classes cover which areas
- `login.md` — how to log in: URL, selectors, env vars, gotchas
- `navigation.md` — verified click paths to common areas (Home → Project → Pipeline, etc.)
- `pitfalls.md` — things that wasted time in past runs; do these differently
- `verification-recipes/` — one file per UI area (`pipeline-editor.md`, `lineage.md`, etc.)
  capturing how to verify bugs in that area: stable selectors, test data needed, common
  failure modes
- `editions/` — **edition/engine-bifurcated context layer** (progressive disclosure). Per
  ticket, load `editions/_shared.md` + one edition file + one engine file (≤3 slices, cost
  guard). `editions/ROUTER.md` has the detection rules (URL base `/metadata`·`/professional`·
  `/finance` → edition; `/sql` vs `/ide/pipeline` → engine). `_shared.md` holds the
  observable-signal taxonomy that grounds verdicts. Pinned to product `releases/v4.2.9`.
- `element-claims.md` — protocol for any present / absent / scrollable / disabled claim
  (source cite + `checks/probe-element.js` probe + `checks/element-claim.mjs` gate)
- `ledger.schema.md` — shape of `<run-dir>/ledger.json`, the evidence ledger `checks/verdict.mjs` reads
- `providers.md` — per-provider fabric facts (databricks, snowflake, bigquery, prophecy_in_memory)
- `plan.schema.md` — `plan.json` / `case-plan.json` shape the driver and `validate-plan.mjs` read
- `verification-recipes/existence-checks.md` — the preflight's cited GraphQL/REST existence calls
- `harness-registry.json`, `selector-index.json` — headless-driver caches (never proof of an element)

Lookup order, cite-or-`UNVERIFIED`, front matter and write-back rules live in the
`verify-fix:kb` skill (`<plugin_root>/skills/kb/SKILL.md`); it wins over this section.

## How to update

- **Don't** add speculative notes. Only add what you confirmed in a real run.
- **Don't** duplicate. Before appending, scan the file for existing coverage.
- **Do** include file paths to ground-truth code (e.g., the page-object class) so future
  runs can verify the note is still accurate.
- **Do** date your entries when adding pitfalls or recipes, so stale notes are easier to
  prune later. Format: `(added YYYY-MM-DD)`.

## Bootstrap sources (read these on first run)

If a knowledge file is missing, read these to populate it:

- `e2e-tests/README.md` — product overview, env-var setup
- `e2e-tests/pageObjects/loginSignup/login.ts` — login selectors and flow
- `e2e-tests/pageObjects/REFERENCE.md` — page-object index
- `e2e-tests/genericUtilities/envVariableFetcher.ts` — how env vars are read
- `e2e-tests/testFrameworks/e2e-tests/config.ts` — base URL, env config
- `e2e-tests/testFrameworks/e2e-tests/test/testBase.ts` — test setup pattern
