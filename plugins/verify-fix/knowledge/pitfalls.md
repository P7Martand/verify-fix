---
name: pitfalls
description: Dated lessons from past verify-fix runs (symptom → cause → fix): Asana/Loom fetch quirks, UI interaction traps, driver and harness defects. Grep for the feature area before planning; not for product behaviour claims, which need a source cite.
last_verified: qa_automation@32ed6def4d 2026-11-26
---
# Pitfalls

Things that wasted time in past verifications. Read before each run; append after each run
if you hit a new one.

Format:
```
## <short title>
**Symptom:** what looked wrong
**Cause:** what was actually going on
**Fix:** what to do instead
**Date:** YYYY-MM-DD
```

---

## Asana ticket URLs may not be the task URL
**Symptom:** `mcp__claude_ai_Asana__asana_get_task` returns 404
**Cause:** Some Asana URLs point at a project view, not a task. The GID in the URL is the
project GID, not the task GID.
**Fix:** Use `mcp__claude_ai_Asana__asana_typeahead_search` or ask the user for the
canonical task link (the one shown in the task detail pane URL bar).
**Date:** 2026-05-26 (preemptive — added at skill creation)

## Loom share links sometimes 403 to yt-dlp
**Symptom:** `yt-dlp` exits non-zero with HTTP 403 on first unauthenticated attempt. **Cause:** The video is a
"workspace-only" Loom that requires sign-in. Past runs failed here and the failure was incorrectly recorded as a
terminal blocker. **Fix:** NEVER skip the Loom and NEVER ask the user to make it public without first running
`fetch-loom.sh`. The script implements a full auth waterfall: 1. Unauthenticated (public videos) 2.
`.loom-cookies.txt` at repo root — the user may have refreshed this since the last run 3. Chrome live cookies
(reads directly from Chrome's cookie store) Run `bash e2e-tests/shell_scripts/skills/verify_fix/fetch-loom.sh
<loom_url> <run-dir>` whenever `loom_url` is non-null. Do NOT pre-emptively skip based on memory of past 403s.
Only escalate to "ask the user" if all three waterfall steps fail and the script exits 1. **Date:** 2026-05-26
(preemptive), revised 2026-06-29 (prior run skipped Loom without attempting cookie waterfall — user had already
refreshed .loom-cookies.txt)

## Clicking Review Work file rows via Playwright
**Symptom:** `browser_click` or evaluate-based `dispatchEvent` on the file row in the Review Work widget does
nothing — no navigation occurs. **Cause:** The click handler is a React synthetic event more than 20 fiber
levels above the DOM node. Raw `MouseEvent` dispatch bubbles up through the DOM but React 17+ synthetic events
don't always fire from externally dispatched events. **Fix:** For navigation verification, use in-app history
API: `window.history.pushState({}, '', '<url>'); window.dispatchEvent(new PopStateEvent('popstate'));` This
correctly triggers React Router's route change. For actually clicking the widget, try Playwright's
`page.mouse.click(x, y)` using coordinates from `getBoundingClientRect`. **Date:** 2026-05-26

## Numeric project IDs are not stable across sessions
**Symptom:** `/professional/project/639` loads `prophecy_basics` rather than the expected project.
**Cause:** Demo environment may reassign numeric IDs, or the ID visible in the Loom URL
belongs to a different user's session view.
**Fix:** After navigating to the numeric ID URL, wait for the page to load and read the
project name from the sidebar header to confirm you're in the right project. If wrong,
search by project name via the Projects page or home Recent Activity.
**Date:** 2026-05-26

## Graph controls dropdown blocked by canvas pointer events
**Symptom:** Clicking graph controls dropdown button (bottom-left, `data-test-id="graph-controls-dropdown-button"`) times out; menu opens but clicking icon items fails.
**Cause:** The react-flow canvas renderer sits above the button in z-order and intercepts pointer events. Even with menu open, canvas intercepts item clicks.
**Fix:** Open menu via `document.querySelector('[data-test-id="graph-controls-dropdown-button"]').dispatchEvent(new MouseEvent('click', {bubbles:true}))`. Find icon items by `svg[data-icon-name="X"]` and click their parent button. Last resort: `page.mouse.click(x, y)` from getBoundingClientRect.
**Date:** 2026-05-29

## Models in SQL project not accessible when on wrong branch
**Symptom:** `/metadata/sql/<id>?entity=model&name=<model>` shows "Model not found. The model might exist on a different branch or be owned by a different user."
**Cause:** SQL IDE opens on user's last-known branch. If model was created on a different branch, it won't appear on others.
**Fix:** Click branch button in footer (`data-test-id="git-info-footer-button"`) → "Checkout Branch" → select the correct branch. If unknown, check ticket Loom or ask reporter.
**Date:** 2026-05-29

## asana_search_tasks returns "Not Found" with tag filters
**Symptom:** `asana_search_tasks` with `tags_any`/`tags_not` returns `{"error":"Not Found"}` even when tags exist.
**Cause:** Unknown — possibly PAT permissions issue or Asana search API rejecting certain tag GIDs.
**Fix:** Use `asana_get_tasks_for_tag` per tag GID and post-filter in code for exclude-tags and custom fields.
**Date:** 2026-05-29

## DOM text check is not sufficient for wizard step verification
**Symptom:** `document.body.innerText` contains "rmbs_loan" so verdict was marked PASS — but the actual step 3 picker showed "No common data models available".
**Cause:** The sidebar and the wizard step 3 picker are separate components using different data sources. The sidebar read from the project file tree; the picker called a CDM listing API. `rmbs_loan` was present in the DOM via the sidebar, not the picker. A substring match on the full page text cannot distinguish between the two.
**Fix:** Always navigate to the *exact component* under test and read its content specifically. For the CDM picker, snapshot or screenshot the tabpanel for step 3 directly. Never substitute a full-page DOM text search for component-level evidence. Always read ALL screenshot files in the run dir before finalising a verdict — a file named `07-FAIL-...` is a red flag that a parallel agent captured contradicting evidence.
**Date:** 2026-05-29

## Parallel ingest agents may capture contradicting evidence that the orchestrator misses
**Symptom:** Orchestrator called PASS based on its own browser session; a parallel ingest agent had already taken a screenshot named `07-FAIL-no-cdms-available.png` showing the bug reproducing.
**Cause:** Phase 1–3 ingest agents run in a separate browser session (or the same session earlier in time) and write screenshots to `<run_dir>/screenshots/`. The Phase 4 orchestrator took its own screenshots in a different run dir under `e2e-tests/.verify-fix-runs/`. The orchestrator never read the ingest agent's screenshots before finalising the verdict.
**Fix:** At the start of Phase 4 for each ticket, list and read the screenshots already present in that ticket's ingest run dir (`.verify-fix-runs/<gid>-<timestamp>/screenshots/`) before opening the browser. If any file is named `*FAIL*` or `*fail*`, treat it as a strong prior that the bug may still reproduce and verify extra carefully.
**Date:** 2026-05-29

## ui-tree (ant-design tree derivative) nodes don't expand via SVG dispatchEvent
`dispatchEvent(new MouseEvent('click',{bubbles:true}))` on the SVG arrow does nothing: the toggle is
bound to `.ui-tree-switcher`, and React's synthetic system never sees a click dispatched at the `<svg>` child.
Call `.click()` on the switcher itself:
```js
// by label text
const node = [...document.querySelectorAll('.ui-tree-treenode')]
  .find(n => n.innerText.trim().startsWith('QA_DATABASE'));
node?.querySelector('.ui-tree-switcher')?.click();
// or when search-filtered to one node
document.querySelector('.ui-tree-treenode-switcher-close .ui-tree-switcher')?.click();
```
Never `page.mouse.click(x,y)` or `dispatchEvent` on the SVG — both fail.
**Date:** 2026-06-29

## Snowflake database/schema names are case-sensitive — QA_DATABASE ≠ qa_database
Snowflake uppercases unquoted identifiers, so `QA_DATABASE` and `qa_database` are different objects and
the wrong case silently resolves to a missing one ("object does not exist" / no data). The QA fabric uses
the all-caps forms `QA_DATABASE` / `QA_SCHEMA`. Copy the exact case from the working fabric config or
ticket evidence; if a ticket says `qa_database` but the fabric was provisioned upper-case, fix the ticket
side, not the fabric.
**Date:** 2026-06-29

## Auto-Run app tickets: the AUTO-RUN *is* the test — never click Run yourself
**Symptom:** a Business-App analysis (`/finance/project/<id>?entity=app&...&action=preview`) shows
"No Data" / "0 Rows" everywhere, looking like the bug repros.
**Cause (verifier-induced false FAIL):** the app auto-executes on load
(`autoRunEnabledOnLoad = app.metainfo.settings.autoRunEnabled ?? true`,
`BusinessApps/AppBuilder/RunAppButton.tsx:75-77`; toggle `app-editor-auto-run-switch`,
`AppEditor/Configuration.tsx:88`). Clicking `app-builder-run-app-button` **cancels the in-flight
auto-run** (`cancelRun`, `RunAppButton.tsx:69,98`). Persistence only happens on SUCCESS
(`updateAppStaleState` gate `if (isSucceeded …)` → `pickAppAnalysisJobsForStorage` →
`saveLastAnalysisRun`, `RunAppButton.tsx:108-118`), so a cancelled run persists nothing.
**Fix:** load and OBSERVE, never click Run. Verify the auto-run fired unaided and completed
(warehouse runs take minutes: DBT init → "Completed fetching N rows from warehouse"), then check
`indexedDB.open('prophecy-index-db')` → store `analysisRuns` → `getAll()`: values keyed
`app__job__run-*` (FIXED, PR #13008), zero `lineage__job__run-*` (broken). Charts restore on reload
only when keyed `app__job__run-*`. PR #13008 changes job-id *keying* (`getCurrentJob`,
`ExecutionService.tsx:2371-2385`; prefixes `utils.tsx:61,63`), not auto-run triggering.
**Date:** 2026-06-22 (ticket 1215792321832154 — verifier clicked Run, cancelled the auto-run, false "No Data")

## source-list-refresh-button is hover-gated — cannot Playwright-click directly  (added 2026-06-29)
**Symptom:** `locator.click()` on `[data-test-id="source-list-refresh-button"]` times out with "element is not visible" even though locator resolves.
**Cause:** The button is CSS-hidden until the tree node is hovered. Playwright's click() requires visibility. DOM `.click()` works because it bypasses the visibility check.
**Fix:** Use `page.evaluate(() => document.querySelector('[data-test-id="source-list-refresh-button"]').click())` when the button must be clicked, OR rely on the automatic `getAllSchemas` call that fires on page load — clicking refresh is often unnecessary for schema-browser error verification.
**Source:** `prophecy-frontend/frontend/core/src/pages/Sql/ProjectBrowser/SourceList.tsx:224`


## regression.cloud.prophecy.io / staging.cloud.prophecy.io: side-nav-logout-button not rendered  (added 2026-06-29, extended 2026-07-09)
**Symptom:** Driver times out waiting for `[data-test-id="side-nav-logout-button"]` after login, even though login actually succeeded.
**Cause:** Not rendered directly in the sidebar on `regression.cloud.prophecy.io` (confirmed 2026-06-29) or `staging.cloud.prophecy.io` (confirmed 2026-07-09) — presumably nested behind a menu.
**Fix:** Use `side-nav-help-more-nav` (regression) or `side-nav-more-nav` (staging) — the "..." icon at the sidebar bottom — as the login anchor for Standard-edition plans on these hosts. Never click logout at all — to force logout/switch accounts use session reset (clear cookies + local/sessionStorage + hard navigate; see login.md). Driver runs need no logout: fresh context per run.

## SQL orchestration-pipeline run button is `graph-pipeline-run-button`, not the config gear  (added 2026-07-09)
**Symptom:** Clicking `sql-execute-button-config-button` on a SQL IDE `entity=pipeline` canvas opens a "Run Configuration" popover instead of starting the run.
**Cause:** `sql-execute-button-config-button` (`ExecutionButton.tsx:454`) is the settings-gear next to the actual run trigger. The real play button's test-id is built dynamically — `EntityGraphView.tsx:568`: `` `graph-${entityType.toLowerCase()}-run-button` `` → `graph-pipeline-run-button` for a pipeline entity. Static index builder missed it (template literal, not literal string) — added manually to `selector-index.json`.
**Fix:** Click `graph-pipeline-run-button` for SQL orchestration-pipeline runs. `lineage-execution-run-button` is a different surface (model/lineage graph view).

## Long-running dbt/warehouse runs exceed the driver's fixed wait timeouts  (added 2026-07-09, corrected 2026-07-10)
`_verify-driver.spec.ts`'s `wait_selector` caps at 60s; real warehouse runs take 1–5+ min.
**CORRECTION (2026-07-10):** chaining identical `wait_selector` steps does NOT stack the budget — the step
loop (`for (...) { ... if (stepError) break; }`) aborts on the first failure, so the repeat never runs.
**Fix:** for >60s targets go straight to bounded interactive MCP — `browser_resize` 1700×870, ≤12 actions,
poll with `browser_wait_for`(time), screenshot only at the moment of interest; cap reached → INCONCLUSIVE
with the precise gap. Also: a `wait_selector` timeout on a `"absent"` evidence row yields
`captured_value: null` exactly like a genuine absence — check `verdict.json.error` before trusting it.

## /orchestrate/history/pipeline returns cross-pipeline, unfiltered run history  (added 2026-07-09)
**Symptom:** Grepping the network response body for "Required var" / `runStatus":"ERROR"` finds many hits even right after a successful run, looking like the bug still reproduces.
**Cause:** `POST /orchestrate/history/pipeline` returns the last ~100 runs across ALL pipelines in the fabric (mixed `pipelineName` values), not scoped to the one just triggered — old failed runs from before the fix (or unrelated pipelines/gems) dominate a raw grep.
**Fix:** Parse the JSON, filter `history[]` by `pipelineName` AND match `startTime` to the moment you clicked run (or take the max `startTime` for that pipeline) before trusting any `runStatus`/`errorMessage` in it. A raw substring grep over the response is not evidence — same anti-hallucination rule as full-page `innerText`.
**Date:** 2026-07-09


## SQL orchestration-pipeline "Problems" panel error carousel — use Next-error button to see all N errors  (added 2026-07-09)
**Symptom:** Only the first of N run-time problems is visible in the bottom Problems panel; easy to mistake it for the only error.
**Cause:** Problems are paginated one-at-a-time with a "1 of N" counter and `Next error`/`Previous error` chevron buttons (aria-labels), not a scrollable list.
**Fix:** Click the button with `aria-label="Next error"` (found by querying all buttons, not by data-test-id — none exists) to page through and confirm none of the N problems match the bug under test before calling PASS.
**Date:** 2026-07-09

## Prop-threaded data-test-ids are missed by the static selector-index builder (added 2026-07-10)
**Symptom:** A plan.json `fill`/`wait_selector` on a real, stable test-id fails `validate-plan.mjs` with `UNRESOLVED_SELECTOR`, and it is also NOT RAW-citable — no source file contains a literal `data-test-id="..."` / xpath form for it.
**Cause:** The component sets the test-id via a **prop** in one file and applies it through `data-test-id={propVar}` in another. Example (CDM Tables column search): `Tables.tsx:405` passes `dataTestId='cdm-tables-search-input'` into `ColumnSearchInput`, which renders `data-test-id={dataTestId}` at `ColumnSearchFilter.tsx:90`. The static index builder only harvests literal `data-test-id='X'` occurrences, so the id never enters `selector-index.json`; and RAW cite-check (`norm(file).includes(norm(loc))`) can't match because no file contains the bracket/xpath locator string verbatim. Same class as the ternary-literal case `newRow` (`packages/ui-v3/src/Table/TableBase.tsx:320` `? 'newRow' :`) — that one happened to already be indexed from an e2e page object.
**Fix:** Manually add the resolved key to `selector-index.json#/test_ids` (documented escape hatch, plan.schema.md) and use `INDEX:<id>`. Prep subagents cannot edit the shared index (out of run-dir scope) → surface via kb-delta and let the orchestrator merge before Phase 4 / re-run. Entry to add for this ticket:
```json
"cdm-tables-search-input": { "sources": ["frontend/core/src/common/lineage/CDM/Tables.tsx:405 (dataTestId prop → ColumnSearchFilter.tsx:90 data-test-id={dataTestId})"] }
```
**Date:** 2026-07-10 (ticket 1216192582435746)


## Prefer DOM toast evidence over /orchestrate/history/pipeline for pipeline-run tickets  (added 2026-07-10)
**Symptom:** Tempted to use `network_response` evidence against `POST /history/pipeline` (called from `useOrchestrationHistoryApis.ts:29`) to prove a run succeeded/failed.
**Cause:** That's the same unfiltered, cross-pipeline endpoint flagged in "/orchestrate/history/pipeline returns cross-pipeline, unfiltered run history" above. The v1 driver's `read_network`/evidence capture does raw substring matching only (`_verify-driver.spec.ts` `captureEvidenceRow`) — it cannot JSON-parse and filter by `pipelineName`/`startTime`, so any plan citing this route as evidence reproduces the exact anti-pattern that entry warns about, with no way to bake in the required scoping at the plan level.
**Fix:** Use the existing DOM toast locators instead — `//*[@aria-label='toast-container']//*[text()='Run completed successfully.']` (`e2e-tests/pageObjects/projectEditorLineage/projectEditorLineage.ts:39`) and `//*[@aria-label='toast-container' and @variant='error']` (`:41`). Both are already reused by SQL orchestration pipelines (`pipelineEditorSQL.ts:1241`), not just Spark/lineage, and are inherently scoped to the one browser session/run under test — no cross-pipeline pollution possible. Ticket 1216367380699737 used this pair as its only evidence rows (no run-history network row at all).
**Date:** 2026-07-10

## Job SelectBox connection fields — config toggle killed globally via JobSelectBox override  (added 2026-07-10)
**Symptom:** A Job gem's select-box field (e.g. a connection dropdown) shows a config toggle
(`custom-config-type-select`) letting the user switch to "config"/"custom code" mode; picking a plain literal
value still gets wrapped as `{"type":"literal","value":"<v>"}` and the backend gem spec (plain
`Optional[str]`, e.g. Email/Slack `*Spec.py:47-55`) rejects the wrapper → `PStringPropertySpec() ... Expected
a 'String' type, but 'MapKind' was encountered` in the Problems panel, even though the user picked a "correct"
value. **Cause:** `Atoms.SelectBox` defaults `allowConfig=true` (`atoms/SelectBox.tsx:389`); nothing in the
Job container disabled it before PR #13229. **Fix:** `pages/Job/Container.tsx` overrides `'Atoms.SelectBox'`
with a `JobSelectBox` wrapper passing `allowConfig={false}` — removes the toggle for every select-box field
inside Jobs (not just Email/Slack), so the value is always the plain string the backend expects. **Verify:**
open any Job gem's Property dialog with a select-box field → `custom-config-type-select` must be absent (INDEX
in selector-index.json); job-level diagnostics badge (`diagnostics-drawer-toggle-button`, see navigation.md)
must show `data-error='false'`.

## Shared staging pipeline runs can fail on unrelated pre-existing test-data issues (added 2026-07-10)
**Symptom:** Triggering a run to verify one bug produces a different, unrelated error (e.g. `Gem
"fetch_mssql_table" failed: replaceSpecificString did not modify the SQL query`) with nothing to do with the
ticket under test. **Cause:** Large shared staging pipelines (e.g. `analyst_working_pipeline_1` /
QA_SQL_Analyst_Databricks_Shared) can carry independent broken gems/test-data unrelated to any one PR. A run
failing is not proof the ticket's specific bug reproduced. **Fix:** Check exactly which gem/step failed and
whether the error matches the ticket's symptom. If the run got past the stage the fix touches (e.g. past
`InitializeRun`/config validation) and failed elsewhere, that's actually evidence the bug does NOT reproduce.
For config-var bugs, directly inspect the active pset's values (pset badge → Pipeline Parameters → search by var
name) — confirms config content independent of whether the whole run succeeds. **Date:** 2026-07-10 (ticket
1216367380699737)

## app.prophecy.ai can lag behind a ticket's merge tag — check /release before verifying  (added 2026-08-28)
**Symptom:** Live-reproducing a ticket's exact repro steps on `https://app.prophecy.ai` still shows the pre-fix behavior even though the PR is merged + tagged.
**Cause:** `app.prophecy.ai` (used as a ticket env, not the QA staging default) is a real deploy target that rolls out on its own cadence — it can be several patch versions behind a just-merged release tag.
**Fix:** Before calling FAIL from `app.prophecy.ai` (or any ticket-supplied non-staging env), run `fetch('/release')` and compare against the PR's merge tag (Asana PR-merged story, e.g. "Tag: 4.2.11.0"). Version older than the tag → verdict is INCONCLUSIVE (`fix_not_deployed`), not FAIL, even if the bug still reproduces exactly — that reproduction is *expected* on an undeployed build, not new evidence.
**Date:** 2026-08-28 (ticket 1217043067922875, PR prophecy-frontend#14011 — env read 4.2.10.5, fix only in releases/v4.2.11 tag 4.2.11.0 / master tag 4.2.12.0)

## Finance vertical-app Home route is `/finance`, not `/finance/home`  (added 2026-08-28)
**Symptom:** Navigating to `<env>/finance/home` inside an authenticated session renders the app's own 404 page ("We can't find that page"), even though `structured-finance.md` §2 lists `/home` as the Home route.
**Cause:** That KB entry describes `RouteMap.Finance.Home` (`url.ts:178,477`), a route object that appears unused by the actual mounted route. The real Home route is `VAPP_Private_Routes.Home`, built from `vAppRouteMap.Home = '/'` (`url.ts:14,46,206`) and mounted at `path={VAPP_Private_Routes.Home.url}` = `/` under the `HistoryRouter basename={productConfig.basePath}` (`PrivateRoutes.tsx:1026-1027`) — i.e. the basename (`/finance`) IS the whole path; there is no `/home` suffix.
**Fix:** Navigate to `/finance` (or `/professional`, `/metadata` for the other editions) directly for the vertical-app Home page, never `<base>/home`.
**Date:** 2026-08-28 (ticket 1217428595328036)

## Staging login has no known Structured-Finance test project  (added 2026-07-10, creds wording 2026-11-23)
**Symptom:** A Structured-Finance ticket with no env/project specified can't be driven on the default env
(`https://staging.cloud.prophecy.io`, the logged-in user's own team) — no Finance-vertical project with a configured
warehouse connection is recorded for it, and `ProjectCard.tsx`
(`frontend/core/src/pages/VerticalApps/ProjectListing/ProjectCard.tsx:217`) has no `data-test-id` on the
clickable card itself (only on its badges/menu items), so "click the first finance project" isn't citable even
if one existed. **Fix:** For Structured-Finance tickets with no env/project in the ticket, this is a genuine
`blocked:low_confidence` — do not substitute `demo.cloud.prophecy.io` (used by other CDM/harmonize tickets, e.g.
project 1776 `auto_abs_cdm`) without the ticket naming it; report the need for a `/finance/project/<uid>` URL with
an existing warehouse connection. There is no shared default login (creds order: SKILL.md "Defaults"). **Date:**
2026-07-10 (ticket 1216193099743598, PR prophecy-frontend#13145)

## Geometric containment is NOT visual-group membership  (added 2026-08-30)
**Symptom:** VG looks like it "lost its gems" after relayout (box shrinks, renders empty) → you call FAIL.
**Cause:** ReactFlow renders nodes as DOM siblings; bounding-box overlap ≠ parentage. A saved layout can have
gems visually inside a VG they don't belong to; a relayout removing that overlap looks like a regression but
is a correction.
**Fix:** read the ReactFlow store, not geometry. Walk the fiber from any `.react-flow__node` up to the zustand
store holding `nodeInternals` (a Map) → use `node.parentNode`, `node.data.isCollapsed`, `node.width/height`,
`node.position`. Child `position` is relative to parent; `parentNode` undefined ⇒ absolute canvas coords.
Flipped a false FAIL → PASS on ticket 1217827287121087 (prophecy-frontend#13999).

## Port-insertion "+" handles are hover-gated display:none — absent-checks give FALSE PASS  (added 2026-08-30)
Same class as "source-list-refresh-button is hover-gated" above. **Cause:**
`PortInsertion/PortInsertionHandle.tsx:26-49` — `StyledWrapper` is `display: none`, shown only via
`.react-flow__handle:hover &`, `.HIGHLIGHTED_NODE_HANDLE &`, or `$open`. Handles sit in the DOM for every normal
gem regardless, so an `absent` sentinel passes on a broken build too. **Fix:** real signal for the collapsed-VG
guard (`!isVisualGroupCollapsed`, `graphToNodes`) = the collapsed VG has **zero `.port-insertion-handle`
descendants**, checked while its handle is genuinely `:hover`, paired with a positive control (hover a normal
gem port → exactly one visible `port-insertion-handle-output` "Add gem after"). Driver cannot do this (no hover
verb; `read_dom` is textContent-only) → interactive rung. Resolved template-literal ids
`port-insertion-handle-input|output` added to selector-index.json.

## Confirm a frontend fix is actually deployed by scanning the live JS bundles  (added 2026-08-30)
Cheap deployment artifact before touching the UI. `curl` env root → extract `/static/js/*.js` from index.html
→ also extract lazily-referenced chunks (`grep -ohE '"\./[A-Za-z0-9_-]+\.[A-Za-z0-9_-]{8}\.js"'`) and fetch
those: graph/IDE code lives in the lazy chunks, NOT the ~55 entry bundles. Grep for PR-introduced identifiers.
**Only object-property / JSX-prop names survive minification** (`pushIconAwayFromPort`,
`onPortInsertionOpenChange`, `connectedNodes`); local fn names (`getEffectiveNodeSize`,
`setSubflowDimensions`) are mangled → absence proves nothing. **Always run control markers** known to be
present (`interim-icon-button`, `graph-node-play-button`) to prove the scan works. Deployment presence is a
separate evidence row, NOT behavioral proof.

## `sql-pipeline-runs-date-range-picker` is attached but never "visible"  (added 2026-08-31)
`DateRangeInput` in `pages/Observation/SQLPipeline/SqlPipelineRuns.tsx:133-145` carries
`data-test-id='sql-pipeline-runs-date-range-picker'` on a wrapper that Playwright never reports as visible —
a `wait_selector` on it times out at 60s even though the Run History page has fully rendered.
Use `sql-pipeline-runs-table`, `sql-pipeline-runs-project-select` or `sql-pipeline-run-type-select`
as the "page rendered" control instead.
**Confirmed in:** 2026-08-31 verification of ticket 1217878205085377.


## Prophecy LSP websocket frames are gzip-compressed — decode before parsing  (added 2026-08-31)
`wss://<host>/api/editor/compressedSqlEditorWs` and `wss://<host>/api/mdws/wsCompressedSubscription/*`
send gzip Buffers (magic `1f 8b 08`). `String(frame.payload)` yields mojibake and every JSON-RPC
`id`/`method` extraction silently returns null. In a Playwright `framesent`/`framereceived` handler do
`zlib.gunzipSync(payload).toString('utf8')` when `Buffer.isBuffer(payload)`.
The orchestrator/execution socket is `wss://<host>/orchestrate/connect/fabric`.


## `context.setOffline(true)` does NOT close an established Prophecy websocket  (added 2026-08-31)
Chromium keeps open WebSockets alive under offline emulation; the socket only closes on the server ping
timeout (~85-105 s), and an outage that long expires auth and exhausts partysocket's `maxRetries: 10`, so
you end up testing the retry budget instead of the reconnect. Use the compression-off + `routeWebSocket`
technique below for a short, controlled drop.

## Vertical-app IDE selectors, SQL pipeline editor  (added 2026-08-31)
Header overflow `ide-header-options-more-options-button` → `ide-header-options-parameters-dropdown-item`
= Parameters dialog (Project/Pipeline Parameters tabs, `dialog-save-button`).
Compile chip `processing-changes-button` / `processing-changes-button-item`
(`common/sqlIde/VerticalApps/components/ErrorCountDrawer.tsx:56-70`, while `useCompilationInProgress()`);
transient — poll, don't single-wait. Run button: see run-button entry above.

## Forcing a SHORT websocket drop: disable compression to move the LSP socket off the Worker  (added 2026-09-01)
`page.routeWebSocket` cannot intercept the Prophecy LSP socket by default because
`compressionEnabled` sends it through a Web Worker (`WebSocketBase.ts:163` → `WebsocketWorker`).
Flip it to the main thread with an init script, then it IS interceptable and its frames are
plaintext JSON-RPC (no gzip):
```js
await ctx.addInitScript(() => localStorage.setItem('config.websocketCompression.disable','true'));
await page.routeWebSocket(/\/api\/editor\/(compressed)?[sS]qlEditorWs/, ws => {
  const server = ws.connectToServer();
  ws.onMessage(m => { record('sent', m); server.send(m); });
  server.onMessage(m => { record('recv', m); ws.send(m); });
});
// drop for ~1-5s (inside partysocket maxRetries:10 -> no recovery modal, no page reload):
conn.server.close(); conn.ws.close({ code: 1001 });
```
Key: `config.websocketCompression.disable` (`utils/localstorage-keys.ts:10,22`) →
`createSqlLspClient()` passes `compressionEnabled:false` (`pages/Sql/index.tsx:131`) →
URL becomes `/api/editor/sqlEditorWs` (uncompressed). Prefer this over `ctx.setOffline`, which
never closes the socket quickly and whose ~100s ping-timeout also expires auth.
**Confirmed in:** 2026-09-01 verification of ticket 1217878205085377.


## A "no duplicates / element absent" assertion needs a POPULATION and a negative control  (added 2026-09-01)
Two ways a clean negative lies: (1) the population was empty — e.g. "no duplicate compile
notifications" when zero compile frames arrived in the window; report `NO_POPULATION`, never a
pass. (2) the detector never worked — parsing failed, so every id read as null. Add a control
mode that plants exactly one duplicate and assert the analyzer flags it. Worked example: a
`CONTROL=1` proxy that relays one client frame twice produced
`dupReq [{count:2, method:"run/prepare"}]` **and** `dupResp [{count:2}]`, proving both detectors
fire before trusting `0/0/0` on the real run.
**Confirmed in:** 2026-09-01 verification of ticket 1217878205085377.


## Short WS drop resumes the LSP session; long drop re-initialises (and duplicates `initialize`)  (added 2026-09-01)
Sub-retry-budget drop (1.8-6.3 s): client RESUMES — `_suppressOpenNotification`
(`WebSocketBase.ts:377,422`) means no `initialize` on the reconnected socket, no recovery modal,
zero page reloads, and no duplicate frames observed.
Long outage (>~85 s, server ping timeout): full resync — the app sends a fresh `initialize`, the
server's `messageQueue/sync` snapshot predates it, and
`MessageQueueLSPClient.setupMessageQueueSync()` (`LSP/base/MessageQueueLSPClient.ts:80-87`)
re-sends it → the SAME JSON-RPC id on the wire twice, 3-8 ms apart. Reproducible on both vApp
editions. Not caused by partysocket buffering (that is disabled via `maxEnqueuedMessages: 0`).
**Confirmed in:** 2026-09-01 verification of ticket 1217878205085377.

## Upload-file wizard dialog corrupts session state after rapid Close+Discard retries (added 2026-09-10)
**Symptom:** After 2+ back-to-back `Close` → confirm-`Discard` cycles on the Source/Target "Upload File" wizard (retrying a failed/adversarial upload), subsequent uploads — even a trivial plain CSV with no special characters — fail at the Properties step with a generic `Unable to read records for schema inference. The file may be empty, corrupt, or in an unsupported format.` toast, even though the file itself is fine.
**Cause:** Unconfirmed root cause; behavior strongly suggests the wizard/session (cluster attach state, or the upload dialog's internal examine-request state) gets left inconsistent after repeated abandon-and-reopen cycles, not a per-file content issue.
**Fix:** A full page reload (`browser_navigate` back to the same pipeline URL) between a failed-upload retry attempt reliably clears it. Don't trust a generic "Unable to read records" result as a real finding unless it's been reproduced on a freshly-loaded session — re-test after reload before recording FAIL.
**Confirmed in:** 2026-09-10 verification of ticket 1213143999137151 (prophecy-orchestrate PR #2523) — datasets that failed mid-run (plain CSV baseline, BOM variant) both passed cleanly on retest after reload; one dataset (header starting with a literal `<tag>`) failed identically both before and after reload, confirming it as a real, reproducible product edge case rather than session corruption.


## Upload wizard: `process-menu-upload-file-button` flow for SQL orchestration pipelines (added 2026-09-10)
**From:** SQL IDE orchestration-pipeline canvas (`/metadata/sql/<id>?entity=pipeline&name=<name>`), Standard edition.
**Steps:** 1. Click `[data-test-id="process-menu-gem-category-source/target-button"]` to open the Source/Target gem menu. 2. Click `[data-test-id="process-menu-upload-file-button"]` — this triggers a native file-chooser (Playwright `browser_file_upload` intercepts it). 3. The upload dialog opens with 4 tabs: Upload File → Location (Catalog/Schema/Table pickers, defaults to the last-used values) → Properties (inferred schema table, `Infer Schema` button) → Preview (data grid, "N Columns / M Rows" footer). Each tab-advance uses the SAME selector `[data-test-id="uploaded-file-next-button"]` (relabeled "Next" → "Done" on the final step). On success, a "File successfully stored" dialog offers `[data-test-id="dialog-cancel-button"]` ("Upload Another") to immediately re-open the file chooser for another upload without re-navigating the Source/Target menu.
**Error signal:** `Unable to read records for schema inference. The file may be empty, corrupt, or in an unsupported format.` toast at the Properties step (click the toast's "More.." for the same text — it doesn't expand with more detail in this build).
**Confirmed in:** 2026-09-10 verification of ticket 1213143999137151.

## testsap hana_1: no CREATE on schema EXT; Escape in gem dialog = discard prompt  (added 2026-09-23)
- `hana_1` (db XG2A147LAB) on testsap.dev.cloud.prophecy.io → `CREATE TABLE EXT.…` fails `SQL Error 258` (insufficient privilege). Use connection-owned schema `ETLEXTERNALD40EA586C8` for scratch tables.
- Pressing Escape inside an SQLStatement/External gem dialog opens "Discard changes!" — never send Escape to dismiss Monaco autocomplete there.
- Infer Schema on a Source gem triggers a "Pipeline run" entry in Run History that executes ONLY that source (verified: no target step) — safe with Append targets.
- Recording for user walkthroughs: Playwright MCP exposes `page.screencast.start({path,size})` / `showChapter()` / `stop()` via `browser_run_code_unsafe`; condense idle time with ffmpeg `mpdecimate=…:max=40,setpts=N/(15*TB)` + title-card stills + concat. Chapter overlays get decimated away → add title cards instead. (ticket 1217254295133506)

## Staging login sends loginType:"Google" even on the password form  (added 2026-09-21)
`prophecy.io` emails are Google-SSO on staging. Clicking `signin-login-with-username-password-button` reveals the
password field but `POST /api/authenticate` still carries `{"identifier":...,"password":...,"loginType":"Google"}`
-> HTTP 403. Not a bad password. Automated password login for a prophecy.io account on staging cannot be assumed;
have a human sign in, or use a non-SSO account.


## ui-v3 Select options are unclickable via Playwright  (added 2026-09-21)
Options render in a portal whose ancestors have no layout box, so Playwright reports "element is not visible" and
`.click()` times out; `element.click()` from page JS is also ignored by React. WORKS:
`document.elementFromPoint(x,y).closest('[role="option"]')` then dispatch `mousedown` + `mouseup` + `.click()`.
Get x,y from a screenshot. Applies to fabric pickers, git-storage/credential selects, etc.


## SQL IDE needs a Databricks fabric with SQL ENABLED, not just any Databricks fabric  (added 2026-09-21)
`InCompatibleOrchFabricBanner.tsx` renders "You're in view only mode. Please create a new databricks fabric with SQL
enabled to make edits." when the attached Databricks fabric is spark-only. On staging 2026-09-21 only 4 of 7
Databricks fabrics were SQL-capable (the `fabric-selection-select` dropdown is the authoritative list):
agent_eval_harness_KG_descriptive, dev_orchestration_databricks(15034), Orchestrationa_..._Databricks_fabric_CRUD, dafgg(14907).
A SQL-capable fabric shows a **Connections** tab on `/metadata/entity/fabrics/<id>`.


## Diagnosing "all run buttons disabled" in the SQL IDE  (added 2026-09-21)
`graph-model-run-button` is aria-label="Execute Job" (the JOB run); the per-node run is
`sql-graph-run-<nodeId>-button` aria-label="Run process" and only mounts while the node is hovered/selected.
If BOTH are disabled while the diagnostics drawer says "No Errors", it is the execution session, not the graph. Check:
(1) `ide-header-options-more-options-button` menu shows the literal status line "Retrying to connect IDE.";
(2) `GET /execution/user/fabric/status` -> `{"fabric":"-1"}` or 400;
(3) `new WebSocket('wss://<host>/execution/fabrics/<id>/sqlWebsocket')` -> readyState 3 immediately.
Browse/metadata still works in this state (`/orchestrate/Hierarchy?connectionName=...&fabricId=...` returns catalogs),
so a healthy Environment tree does NOT prove you can run anything.


## data-test-id="attach-button" is the AI-chat file attach, NOT the cluster attach  (added 2026-09-21)
It sits at the bottom-left of the "Message Agent..." box (aria-label="attach-btn") and opens a native file chooser,
which then blocks every other Playwright tool until cleared (`browser_file_upload` with no paths cancels it).
The cluster control is `sql-attach-cluster-button` / `indicator-to-attach-cluster`.


## Shared-team fabrics on staging have no Databricks PAT — use your own team's  (added 2026-09-21)
The attach-cluster popover is the only place that says why a run is impossible: "Credentials for the fabric <name> are
missing. Please click here to update fabric." On staging 2026-09-21 every shared_team Databricks fabric
(dev_orchestration_databricks 15034, agent_eval_harness* 13563, Orchestrationa_..._CRUD 14380) was missing its PAT. Verify a fabric cheaply WITHOUT the IDE: open
`/metadata/entity/fabrics/<id>/providers` and click **Test Connection** — `POST /execution/testConnection/spark/databricks`
returning `{"success":true,...}` (with cluster policies) means the stored token is good. The fabric picker is searchable:
type into `[data-test-id="fabric-selection-select"] input`; its `role=option` innerText reports fabric IDs, not names,
and the list is virtualized, so filter rather than scroll.


## Never regex the whole body for run status — the AI chat panel poisons it  (added 2026-09-21)
The SQL IDE's left "New Conversation" panel keeps prior agent transcripts containing strings like
"Run completed successfully", "Failed due to error in ...", "Error while executing job". Matching
`document.body.innerText` for run outcome yields instant false PASS/FAIL (observed both). Use instead: the per-node
`N rows` badge on `.react-flow__node`, the `Running..` toast disappearing, or the preview footer's
`Last run: <n>s` changing between runs.


## Aggregate gem blocks a pipeline run until configured  (added 2026-09-21)
An unconfigured Aggregate fails the whole pipeline with "At least one aggregate expression is required in Aggregate."
and a generic "Unable to run pipeline ..." toast. When you only need a downstream gem to force an input-port
materialization, either configure one grouping/aggregation or pick a gem with no required config.

## Edge interim shows the SOURCE side, not the target table  (added 2026-09-21)
Clicking the small chart icon on a Script->Target edge previews the upstream gem's output, so the row count never
reflects what actually landed in the target (an append that doubles the table still reads "2 Rows"). The Target gem's
Data tab shows its schema but no row count. To verify an append/row-count in the UI you need a separate Source gem
reading the target path back, or warehouse-side inspection.

## SQL Table target Location: typed schema + Enter becomes a quoted literal `'name'`  (added 2026-09-23)
Typing `qa_database` + Enter stores `"schema": "'qa_database'"` in the model config and dbt creates a schema literally named `'qa_database'` (run still "successful"). Always click the plain list item (list order now: `'qa_database'`, `qa_database`, …). Verify via model config in Code view before trusting a read-back. Filed as bug (ticket 1215983130180810).


## Upload wizard auto-starts the AI agent and locks the canvas read-only  (added 2026-09-23)
After "File successfully stored" → Done, the chat agent runs "Analyze this source…" and the canvas shows `Read-only` until stopped (stop button in chat input ≈ (663,805)). It also renames gem labels (e.g. `customer_contacts_csv`) — address gems by `data-id`, not label.

## "Update Git Account" in a project's Update Credentials edits the SHARED saved credential  (added 2026-09-27)
External Git Config → Update Credentials → `git-connect-git-account-button` ("Update Git Account") opens edit mode for the saved cred; OK shows "Confirm Update — Changes will be reflected in all projects linked with these credentials". Never confirm. To switch one project's creds use `git-connect-credentials-select`; picking a bad-token cred triggers server re-validation ("Git connection failed") so an invalid token cannot be linked via UI. Settings → Git → Add new saves creds WITHOUT contacting the host. SQL projects open read-only on `main` (checkout a dev branch first); Prophecy keeps per-branch working copies, so switching branches with uncommitted files does not error.

## Project create/clone dialogs: creds list is filter-first; never relink a project to its own URL  (added 2026-09-27)
`git-connect-credentials-select` only renders a few options — type the alias (e.g. `Prophecy Managed`) before clicking "Prophecy Managed Git Credentials". Seeing only personal creds does NOT mean managed git is unavailable — it always is, and it is the default for new projects (see navigation.md, added 2026-11-19). Picking a non-default team on `/metadata/create/project` flips the template to Custom (Continue → Git step → Complete); success = "Your project is ready!" dialog, not a URL change. Clone dialog (`project-operation-*`, `clone-project-submit-button`) requires a git account — use Prophecy-managed to avoid pushing. `linkExternalGit` with the project's CURRENT URL fails on `user_repositories_unique` AND leaves the project with no active repository (staging 4.2.12, ticket 1216831862004744) — use throwaway projects only. Git connection policy (SEC-686) is env-var only (`SECURITY_GIT_CONNECTION_POLICY` + metagraph restart); staging runs Unrestricted.

## New MultiColumnRename/DynamicSelect gem shows empty input port until page reload  (added 2026-09-29)
**Symptom:** freshly wired gem shows `in0: … Please connect input ports and fix upstream`; run → `missing resolved pipeline graph for pipeline codegen`. **Fix:** Save to Draft → Save, then `page.reload()` (~20 s); columns appear. Also: `page.screencast` is per-page — call `stop()` on the tab that started it (stopping on another tab silently records nothing).

## SQL IDE project browser tree is virtualized (added 2026-09-29)
Entities below the fold are not in the DOM — `//*[@data-key]//*[text()='<name>']` fails. Fill `project-browser-search-input` first, click the hit, then clear. Code view tree likewise virtualized; read files via `window.monaco.editor.getModels()` after opening.


## Job canvas load hides behind "Invalid Databricks Token" dialog (added 2026-09-29)
Opening a SQL Job on staging `dev_sql_databricks` pops a token dialog a few seconds late; canvas nodes render after it. Dismiss (Cancel) and wait for `.react-flow__node` before reading — an early read returns an empty canvas (false "job gems missing").


## Rollback ground truth = GitHub tree, not UI toast (added 2026-09-29)
For git-backed rollback checks diff the IDE read-back against the target commit's files via `gh api repos/<org>/<repo>/git/trees/<sha>?recursive=1` + contents API; pipeline graph lives in `.prophecy/ide/pipelines/<name>.json` (`processes[].metadata.{label,x,y}`, `metainfo.configuration.schema.fields` = pipeline params, `metainfo.schedules`). `pipelines/<name>.py` is a stub.

## Release-branch follow-up commits can supersede the ticket's QA test plan  (added 2026-10-04)
Before asserting a test-plan case, list later commits on the release branch for the PR's touched dirs:
`gh api "repos/SimpleDataLabsInc/prophecy-frontend/commits?sha=releases/<ver>&path=<dir>"`.
Ticket 1214261226272743: plan said Spark IDE shows the Snowflake pwd banner; `87ea8b9ecc` removed it (Snowflake projects only). Grade against current code, flag the spec drift.


## Fabric create form fires native "Leave site?" — freezes Chrome-extension CDP  (added 2026-10-04)
`/metadata/create/fabric` with a typed name registers beforeunload; Cancel/navigate opens a native dialog that blocks `Input.dispatchMouseEvent` (30s timeout). User must click Leave. Inspect the form without typing a name where possible, or run that case last.

## Built-in browser pane + recording  (added 2026-10-05)
- `resize_window` emulation larger than the pane → pane + `computer screenshot` FREEZE (stale image while DOM changes). Don't emulate; ask user to widen/expand the pane (Prophecy IDE needs ≥ ~1300 css px; CSS `zoom` breaks popup hit-testing).
- macOS `screencapture -v -V <s>` works for recording but SIGINT does not stop it early → record in fixed 120 s chunks gated by a flag file. It captures whatever app is frontmost: a hidden pane / app switch = lost footage (verify with a per-10 s luma probe of the pane region before building the video).
- Cmd+C/Cmd+V gem copy-paste does not work in the pane (clipboard); gem "…" menu has no Duplicate.
- Staging Snowflake SQL projects open read-only ("You're in view only mode. Please create a new snowflake fabric to make edits.") — password-auth deprecation in 4.2.12; use a BigQuery project for SQL-IDE UI checks.
- Unconfigured Aggregate gem re-rendered as `data-gemtype="Reformat"` after a Code-view edit round-trip (unfiled observation, 2026-10-05).

## Staging Table wizard writes underscore source names — dotted names need a typed sources.yml edit  (added 2026-10-06)
4.2.12 `getSourceName` (`common/utils/getSourceName.ts`) joins db/schema with `_` (dotted only for legacy projects). To reproduce dotted-source bugs: Code view → `prophecy-sources/sources.yml` → select the name and TYPE `catalog.schema` (real keystrokes). `monaco.editor.getEditors()[0].executeEdits(...)` changes the model but is NOT persisted (reverts on reload). New sources added only in yml do not appear as Table entities — create tables via wizard first, then rename. Hand edits to `apps/*.py` revert within ~3 s; use the Prophecy agent to exercise Python→JSON.


## Narrow built-in browser pane: use CSS zoom, not viewport emulation  (added 2026-10-06)
At ~900px the SQL IDE overflows. `resize_window` emulation (1500×950) renders but clicks are dropped. `document.documentElement.style.zoom='0.6'` works: screenshot coords click correctly, `getBoundingClientRect()*800/innerWidth` = screenshot coords. Screenshots of the pane can lag several seconds behind the DOM — confirm state via DOM reads before acting. Zoom resets on reload.

## prophecy_basics fix merged but untagged — pin packages.yml to merge SHA  (added 2026-10-07)
SQL projects pull prophecy_basics as git dep in `packages.yml` (`revision: "1.0.18"`, `git: https://github.com/prophecy-io/prophecy-basics`). Update Dependency picker lists only published tags (`gh api repos/prophecy-io/prophecy-basics/tags`). Merged-but-untagged fix: Code view → packages.yml → set `revision` to merge SHA → Packages panel reload (shows SHA + Update badge, recompiles) → run. Revert to tag + reload after; re-run baseline to prove causality. Report verdict as "fix commit only" + release gap.

## Built-in browser pane: resize_window emulation freezes screenshots  (added 2026-10-08)
**Symptom:** after `resize_window` custom size (1440/1600 wide), screenshots stop updating while DOM changes (JS shows new state). CSS `zoom` on html breaks 100vh layout. **Fix:** reset to `desktop` and ask the user to widen the pane (~1300px+); then screenshots scale to an 800-wide frame and work. Verify state via JS, not a possibly-stale screenshot.


## ProjectBrowserDropdown is vertical-app only  (added 2026-10-08)
`pages/Sql/ProjectBrowser/ProjectBrowserDropdown.tsx` is imported only by `verticalApps/VerticalAppsEntityTabs.tsx` and `verticalApps/projectLanding/ProjectBrowser.tsx` — not reachable on Standard `/metadata` SQL IDE. UI tweaks there need a Professional/Finance account.

## Agent v4 rarely emits inline Table widget  (added 2026-10-13)
For query/preview prompts the agent answers with markdown tables (`md-table-block`) + "View more" → TablePreviewDialog (TableWidgetV4 `PreviewTable`). Backend `Table` widget (`table-widget-preview-table`) only carries processId/portId gem output and was not emitted in 3 prompts. Verify chat-table rendering via md table + dialog. Radix tooltips on md cells need `PointerEvent('pointermove',{pointerType:'mouse'})` on the `[data-state]` trigger — extension hover doesn't open them.


## compactNumber still used outside agent chat (4.2.12)  (added 2026-10-13)
After FE#14602 chat tables are raw, but Analysis/Dashboard KPI tiles (MetricChartImpl.tsx:302), chart Y-axis/bar/funnel labels (ui-v3 Charts worker), chart hover/audit tooltips (chartInspectPrompt.ts) and KG banner (pages/Sql/KG/Banner) still render K/M/B — e.g. KPI MAX(yyyymm)=202402 → "202K". Don't mark dashboard number-format checks PASS off the chat fix.

## Capture LSP frames in the Chrome extension (no Playwright)  (added 2026-10-24)
`localStorage['config.websocketCompression.disable']='true'` + reload → plaintext JSON frames. Hook `WebSocket.prototype.send` to grab the socket instance and `addEventListener('message')` on it; strip `csrf-token` from URLs/strings before returning output (the extension blocks results containing it). Messages >20 KB: regex, don't JSON.parse truncated slices.

## Copilot auto-label/description races — hold the LSP reply  (added 2026-11-16)
Race bugs that depend on when Copilot's name or description arrives (gem auto-label on Save) need a held reply, because the natural window is only 2–12 s. Find the LSP client in the React fiber: it is the hook state with `handleMessageData` and `send`. Wrap `handleMessageData` and delay the messages that contain `"type":"CopilotNodeLabelResponse"` (name) or `CopilotGemDescriptionResponse` (description) with a `setTimeout`. Wrap `send` to capture outgoing `properties/didChange` property paths. Read the result back from the redux store (`memoizedProps.store` in the fiber): `$graph.currentPipelineGraph.processes[id].metadata`. A reload drops the wrappers, so install them again.

## Unified IDE layout override key is `config.unifiedLayout.enabled`, not `unifiedIdeLayout`  (added 2026-11-19)
**Symptom:** the 4.2.14 "Design System Coherence" ticket (1218090318473925, FE PR 15134) says to turn the layout off with `localStorage.setItem('config.unifiedIdeLayout.enabled','false')`. That key does nothing. A leftover `false` from an earlier run also makes the classic layout load silently, so unified-layout checks look like FAILs.
**Cause:** the build reads `config.unifiedLayout.enabled` (found in the live `shell-context.*.js` bundle on staging 4.2.14). Only `'true'`/`'false'` work, and a change needs a page refresh.
**Fix:** before testing, check `localStorage.getItem('config.unifiedLayout.enabled')`. For flag-off checks, set it to `'false'` and reload. Afterwards run `localStorage.removeItem('config.unifiedLayout.enabled')` and reload.
**Date:** 2026-11-19
## Fabric inventory by env — which fabrics actually work (Nov 2026)  (added 2026-11-19)
Supersedes the 09-23 "use `unified_fabric_1`" entry (staging now 403s it).
- **staging** (v4.2.14): Databricks workspace has PATs DISABLED → every PAT-auth fabric (14308 `unified_fabric_1`, 11114, 11123, 14200, 6547, 9767) fails "Unable to verify connection details" / `API tokens are disabled for your organization ... 403 Forbidden`; upload says "Please connect to a cluster to upload files." Working: `my_dbx_fabric` 15045 (qa_team.qa_orchestration, +test team) and `working-databricks-0` 14907 (qa_team.qa_database, only Deploy-able fabric). 8300 `sssaaas3sql` = per-user Databricks OAuth → don't automate. Snowflake 15048 works (key-pair). All BigQuery fabrics: "Invalid JWT Signature"/"Invalid grant". Attach 15045 via the Databox fabric "Connect" button (the "Select a fabric" dialog may never appear).
- **regression1**: `dev_sql_databricks` → "You're in view only mode..." + V4 chat send blocked ("connect to Prophecy Automate fabric"); use `dev_orchestration_databricks` (8361), an In-memory fabric, or `dev_sql_bigquery` (263). `dev_inmem` has no S3/SFTP → use `dev_orchestration_inmemory` (DuckDB + `s3` + `sftp`). Dismiss "Some connections need you to sign in again" with "Remind me later".
- **uitesting**: pipeline fabric picker lists only Databricks; Snowflake/BQ/In-Memory only via SQL *model* projects (see navigation "Create non-Databricks SQL projects"). `bq_fabric_wrarts` = `invalid_grant`. `qwert123_whitelisted`: ProphecyFileSystem/sharepoint/snowflake_1 only; PFS reads fail "databox encryption keys are unavailable".
- **testsap** (`releases_v4.2.13`): `qa_BQ_orch` has `hana_1`, `s3_1` (`s3://qa-prophecy/tmp/<file>`), snowflake_1, databricks_2, Postgres, Mongo, SFTP/ADLS; no GCS; pipeline runs fail (no compute, `getmetadata Forbidden` toasts) → verify via gem dialog + Code view only.
- Fabric picker is a virtualized combobox: type name, click visible exact-text option. Shared Spark cluster "Cluster Restart is required" → **Connect Anyway**, never Restart.


## Parallel subagent fan-out on one Chrome — rules  (added 2026-11-19)
Observed in 6 fan-out runs (staging/regression/testsap, 2026-11-13..19):
- All agents = same +test userId → attribute pod-log lines by sessionId (read from sandbox/edweb log right after connect) + timestamp; record both per agent.
- Agent run / Save to Draft take PROJECT-wide locks, and Save to Draft commits ALL pending changes in the project → one `vf_` project per agent; never on shared harness projects.
- Cap ≤8 agents, stagger starts: testsap project init fails `POST http://athena:9901/api/v1/sandbox` → "We're at capacity" (clears after ~3-4 min). With 8 agents IDE schema refresh takes 20-110 s (vs ~5 s) → wait on signals (problem count / Output schema), never fixed sleeps.
- Shared-state steps (fabric sweep, pod restart, flag flip) must be serialized + announced; give each agent its own fabric for once-per-fabric behavior.
- Recorder/GIF captures the whole tab group → frames from other agents' projects (wrong evidence + privacy). Never attach agent-made videos; re-record each repro sequentially in ONE own tab after agents finish.
- Tabs with dirty IDE state/dialogs sit behind native "Leave site?" → `tabs_close_mcp`/`navigate` time out and typed text lands in the dialog. Cancel/Discard dialogs before closing; leftovers need a manual Leave by the user.
- Staging can restart mid-run (edweb pod swap) → re-run the interrupted case; re-grep logs on the NEW pod.


## Re-repro "suspected bugs" alone before filing; check pod health first  (added 2026-11-19)
Subagent "suspected bugs" were 2/5 DNR on a sequential recorded re-check (staging 2026-11-19) → always re-repro alone before filing. AI-description symptoms (stale `{#No SQL query provided.#}`, IDE busy ~2 min after Save) appeared ONLY while the copilot pod was OOM-crash-looping (healthy: describe 4-8 s) → check copilot/edweb pod status (read-only) before filing AI bugs. Staging edweb/app/metagraph may be scaled down mid-run ("Under maintenance", unsaved edits lost). Freeze of a tab right after leave-click while holding a lock (0/3 on deliberate retry) is unproven automation-vs-product → don't file without manual repro.


## Verdict rule: test-plan case tied to a filed bug = Fail, never Partial  (added 2026-11-19)
After filing a bug, flip every plan case whose expectation it violates to Fail, even when output is correct (perf-only bug). Partial = not fully exercised only (no UI control, engine not covered, env restarted mid-case). Source: user instruction 2026-11-19.


## Code View edits: force a real rebuild, prove the read-back  (added 2026-11-19)
- Whitespace-only, comment-only or end-of-file-only edit + Visual/Cmd+S often sends NOTHING (no codegen). Use a semantic edit (`> 5` → `> 6`, swap two kwargs) + a `# marker` comment, click into editor + real keystroke, then save.
- Marker gone / args re-sorted = read-back happened. If graph unchanged after save 1, later saves may not re-push (marker survives until Visual→Code).
- Regenerated code HIDES null blocks (`x = None` dropped) → read true state from the gem dialog. Compare SQL byte-identity by hashing Code view text.
Observed testsap 2026-11-13, staging 2026-11-19.


## SQL gem palette gaps — Agent substitutes SQLStatement for real gems  (added 2026-11-19)
SQL (Databricks) 4.2.14: no multi-output gem (no Router/RowDistributor; SQLStatement has no add-output). FlattenSchema IS in Prepare palette but the in-product Agent claims Snowflake-only and writes a SQLStatement; In-Memory Agent emits SQLStatement DuckDB PIVOT, not the Pivot gem. Reformat has no per-row description. Need real gem coverage → drag the gem manually or use Snowflake 15048; else mark BLOCKED/PARTIAL up front. Observed staging 2026-11-19.


## Prophecy File System files are per-fabric  (added 2026-11-19)
IDE upload lands at `fabrics/<fabricId>/projects/<pid>/<file>`. Scheduling on another deploy fabric (e.g. 14907, built on 15045) → run fails in ~78 ms `file not found`. Re-upload while attached to the deploy fabric; publish the schedule disabled again after the test. No UI upload to S3/SFTP: Upload File → table → External Target (S3/SFTP csv/json/parquet/xlsx) → External Source on that path (CSV row order changes). Big files (500k rows) hang Upload File → generate with SQLStatement `range(500000)` + External Target. Observed staging/regression 2026-11-18/19.


## Snowflake creds: password fabrics, MFA bypass, warm tabs keep old creds  (added 2026-11-19)
- Create Fabric > Snowflake offers "Username & Password + MFA" (`mfa`), Key-pair, OAuth, OIDC — no plain `pwd`; existing 15048 / dev_sql_snowflake 10382 are key-pair. Plain-`pwd` fabric = API/GraphQL only.
- Throwaway SF users: `TYPE=LEGACY_SERVICE` rejected; `TYPE=PERSON` login fails "Multi-factor authentication is required" → `ALTER USER <u> SET MINS_TO_BYPASS_MFA = 1440` (24 h max, re-run daily). `USER_LOCKED_TEMP` after retries → `ALTER USER <u> SET MINS_TO_UNLOCK = 0`. Run from IDE SQL Shell on an ACCOUNTADMIN fabric.
- After rotating a fabric's creds, an OPEN IDE tab keeps the old SF session (`CURRENT_USER()` unchanged), then fails `390111 Session no longer exists. New login required`. Reload/new tab before asserting; prove with `SELECT CURRENT_USER(), CURRENT_ROLE()` in a gem.
Observed staging 2026-11-19.


## Prophecy MCP connector = demo env only  (added 2026-11-19)
`prophecy_*` MCP tools (whoami/projects/run_gem) act on demo.cloud.prophecy.io as the connector account: no staging/regression access, "Access denied" on other teams' projects. For staging/regression use the Chrome session + in-page GraphQL/REST. Observed 2026-11-19 (two sessions).


## Staging CSP blocks `eval` in injected helpers  (added 2026-11-19)
`javascript_tool` helpers using eval/`new Function` fail under staging CSP. Inject DOM/script directly. Pattern: on-page request/response evidence panel → record as GIF for API-only bugs (recorder doesn't capture REST calls). Observed staging 2026-11-19.


## IDE lock / presence harness — what works, what's BLOCKED  (added 2026-11-19)
- Same user in 2 tabs works. Start the OBSERVER tab/poller first, then the actor; closing the first tab of the MCP tab group kills the group. Mark `t0` right before the action; poll 250 ms (+0.1-0.3 s tool latency).
- Banner: `<User> is editing Pipeline <name>. Read-only mode is active.` + Take Over (models: "editing Model <name>"; agent run: "is using AI agent on project <p>. Read-only mode is active." — no Take Over). Second tab on a locked pipeline = read-only canvas → "Take Over".
- Dropped-session stand-in: `POST /api/editor/sqlEditor/session/cleanup` with peer session id → peer lock+avatar clear ~2-4 s, killed tab silently reconnects ~25-30 s.
- BLOCKED up front (extension limits): per-tab offline, Reconnect button, second account, merge conflict on a fresh project.
- Sign out ("…" in left nav) logs out ALL tabs of the Chrome profile → run it last, re-login as +test. Dropped edweb WS ("RDC WebSocket receive error") leaves agent "Thinking..." + read-only canvas → reload once.
Observed staging 2026-11-18, uitesting 2026-11-16.


## Cluster feature-flag flips (Copilot/Agent V4) — user runs them, expect logouts  (added 2026-11-19)
Flags in configmap `cp-env-cm` (regression1): `COPILOT_ENABLED`, `COPILOT_KINESIS_ENABLED`, `AGENT_V4_ENABLED_DEFAULT`, `SHOW_POST_LOGIN_COPILOT_POPUP`, `ENABLE_IMPERSONATION`. kubectl is read-only for us → ASK the user to patch + `rollout restart` (app/edweb/metagraph/copilot/knowledgegraph); confirm via `/api/globalConf` (`copilot.enabled`, `agent.v4.enabled.cluster`).
- Each restart logs the Chrome session out (503 ~40 s → 401 → `/metadata/auth/signin`); stop agents before a flip; user re-logs in inside the CONTROLLED Chrome window.
- Lens save from a stale copy silently drops keys → verify with `kubectl exec ... env`.
- cp-env-cm change restarts neo4j+knowledgegraph; KG exits 1 (`Cannot verify connectivity to neo4j ... :7687 connection refused`) 3-4× for ~90 s — expected, not the OOM bug.
- Athena "Agentic AI" toggle flips all copilot flags AND deletes AI deployments. Cmd+K "Flags" palette = dev builds only; deployed envs: browser key `config.copilot.enabled=false` (FE-only).
Observed regression1 2026-11-18/19.

## Harness live acceptance — open in SQL IDE, second run = `reuse`  (added 2026-11-23)
`_verify-harness.spec.ts` creates SQL pipelines with `addPipeline`, which every older caller used only on Spark
projects — unproven on SQL analyst projects. After a harness run whose `action` is `create_pipeline` or
`create_project_and_pipeline`, the run must show `vf_<gid>_pipe` opening in the SQL IDE (a case navigating into
it, or one added `navigate` + `wait_selector` step), and the next run of the same ticket must report
`action: reuse` with the same `project_id`. Anything else is a harness defect: report it, do not delete or
recreate the project by hand. (v3.1 build, PENDING-LIVE)
