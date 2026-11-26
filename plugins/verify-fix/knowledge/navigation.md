---
name: navigation
description: Click paths and in-app navigation recipes confirmed in past runs (SQL IDE entities, env tab drill-down, vertical-app routes, orchestration canvas). Grep for the feature area; not a substitute for orb ui/routes.yaml deep links or a source cite.
last_verified: prophecy-frontend@30613fb16f 2026-11-23
---
# Navigation recipes

Verified click paths. Add an entry only after a run actually used it.
Format: `## <Destination>` + `**From:**` / `**Steps:**` / `**Confirmed in:** YYYY-MM-DD ticket <gid>` / `**Page object:**`.

---

## SQL IDE — Skill entity
**From:** Project home (`/professional/project/<id>`)
**Steps:** 1. Click skill name in the "Skill" section of Browse Project sidebar.
**Confirmed in:** 2026-05-26 verification of ticket 1214976008363927
**Resulting URL:** `entity=skill&name=<skill-name>`

## SQL IDE — Pipeline entity
**From:** Project home (`/professional/project/<id>`)
**Steps:** 1. Click pipeline name in the "Pipelines" section of Browse Project sidebar.
**Confirmed in:** 2026-05-26 verification of ticket 1214976008363927
**Resulting URL:** `entity=pipeline&name=<pipeline-name>`

## Check deployed version of an environment
**From:** Any authenticated page
**Steps:** `fetch('/release').then(r => r.json())` → `{"version":"releases_v4.2.X"}`
**Confirmed in:** 2026-06-23 verification of ticket 1215647526922576
**Use:** Compare env version against the PR's merge tag to confirm the fix is deployed before calling FAIL.

## SQL IDE — Environment tab: search-then-expand DB→Schema→Table (schema-browser drill-down)
**From:** SQL IDE (any `/metadata/sql/<id>` page) with the Environment right-panel open
**Steps:**
1. Click `source-list-refresh-button` to trigger `getAllSchemas` via the execution service.
2. Wait ~12 s for the schema tree to populate (`treeItemCount > 0`).
3. Type the exact database name (uppercase for Snowflake — e.g. `QA_DATABASE`) into
   `[data-test-id="project-browser-search-input"]` to filter the tree.
4. Expand the database node: `document.querySelector('.ui-tree-treenode-switcher-close .ui-tree-switcher')?.click()`
   (see pitfalls.md — DO NOT use SVG dispatchEvent or page.mouse.click).
5. Wait for child schema nodes to appear, then expand the target schema the same way.
6. Expand the target table node; confirm the column list renders without `error-toast`.
**Search case note:** Snowflake stores unquoted identifiers uppercased (`QA_DATABASE`,
`QA_SCHEMA`). Typing lowercase in the search box returns both upper and lower matches if
both exist — always match against the uppercase node to confirm you are on the right object.
**Confirmed in:** 2026-06-29 verification of ticket 1215647526922576
**Selectors:** `project-browser-search-input`, `source-list-refresh-button`, `error-toast`
(all in selector-index.json)

## SQL IDE — In-app navigation (without page reload)
Use `window.history.pushState({}, '', '<url>') + window.dispatchEvent(new PopStateEvent('popstate'))`
to simulate React Router navigation in Playwright when you need to test state transitions
(viewType changes, tab persistence) that don't survive a full page reload.

## Driver: navigate step accepts relative paths (added 2026-06-29)
Fix applied to `_verify-driver.spec.ts`: `runStep` now accepts `envBaseUrl` param and prepends it for relative `navigate` paths (`to.startsWith('http')` guard). Plans may use either full URLs or paths relative to `env_base_url`.


## verdictEngine: absence sentinel (added 2026-06-29)
Fix applied to `verdictEngine.ts`: `expected_value="absent"` is a special sentinel — `captured_value===null` (element not in DOM) matches as PASS; non-null (element present) matches as FAIL. Use this for "error dialog must NOT appear" evidence rows.

## run-fleet.sh: PLAN_PATH must be absolute (fixed 2026-07-09)
Bug: relative `$plan` path + later `cd` into `e2e-tests/testFrameworks/e2e-tests` before invoking the driver made `path.resolve(PLAN_PATH)` resolve against the wrong cwd — `verdict.json` silently wrote to a shadow dir nested under `e2e-tests/`. Fix: `RUN_ROOT="$(cd "$RUN_ROOT" && pwd)"` right after reading the arg, so derived plan paths stay absolute through any later `cd`.

## Headless driver files were on branch `verify-fix/v2.0`, not `verify-fix-update` (found 2026-07-09)
`_verify-driver.spec.ts`, `verdictEngine.ts`, `selectorResolve.ts`, `playwright.verify.config.ts` (now `e2e-tests/testFrameworks/e2e-tests/verifyFix/`, was `.../test/bugFixes/`) exist on sibling branch `verify-fix/v2.0` (same base commit) but were never merged into `verify-fix-update`. Pulled via `git checkout verify-fix/v2.0 -- <paths>` (clean 4-file additive diff) to unblock Phase 4 — still uncommitted here; needs a decision on properly merging `verify-fix/v2.0` vs. committing these files directly.

## CDM authoring view (Structured Finance) — Tables tab column search + add-column filter fix (added 2026-07-10)
**From:** Vertical-app CDM project URL `/finance/project/<uid>?entity=cdm&name=<cdm-name>` (e.g. demo.cloud.prophecy.io project 1776, `auto_abs_cdm`). **Layout:** `CDMView` → Tables tab
renders the CDM's columns directly in one `schema-table` (no accordion expand needed; 165 cols for `auto_abs_cdm`). Top column search = `cdm-tables-search-input` (`Tables.tsx:405`,
placeholder "Search by name or description…"); when a query is active `cdm-tables-filter-status` appears and `debouncedSearch` flows to each `CDMTableRow` as `searchQuery`. **Fix under test
(PR #13140):** when `searchQuery` is set, the per-table `Add Column` button (`cdm-table-add-column-button`, `TableRow.tsx:484`) gets `disabled` + tooltip "Please remove the active filter to
create a new column", and `disableAddRow={Boolean(searchQuery)}` (`TableRow.tsx:510`) is passed to `SchemaTable` (`:414` `buildNewRow=disableAddRow?undefined:…`), which removes the empty
inline add-row. That add-row is the element with `data-test-id='newRow'` (`TableBase.tsx:320`, only rendered when `buildNewRow` is present). **Verify signal:** after filtering with a real
column term (e.g. `seller_loan_id`), `[data-test-id="newRow"]` must be ABSENT (fixed) vs present (broken). Driver reads textContent only, so the button `disabled` attr is NOT directly
capturable — the `newRow` absence is the capturable proof. Guard against false-absent with a `wait_selector schema-table` step after the fill (no table rendered → step fails → absent
evidence goes inconclusive, not false-pass). **Confirmed in:** 2026-07-10 prep for ticket 1216192582435746 (Loom pre-fix @12s/@20s shows the blank `newRow` still present while filtered).

## Structured-Finance data-mapping: bulk-approve "Review failure" flow (added 2026-07-10)
**From:** Data Mapping studio (`/finance/project/<id>?entity=datamapping&name=<mapping>`). **Flow:** click bulk-approve `studio-approve-all`
(`prophecy-frontend/.../data-mapping/studio/StudioProgressBar.tsx:285`) → if any DQ checks failed, the warning dialog `data-mapping-approve-dq-failed-dialog`
(`.../data-mapping/approveWithDqFailuresDialog.tsx:75`) opens with ok=`Review failure` / close=`Approve anyway`; ui-v3 dialog ok button test-id is `dialog-ok-button` (e2e convention, e.g.
`e2e-tests/pageObjects/pipelineEditor/sql/environmentVariableSQL.ts:26`). **CDM Data Quality view:** `Review failure` opens studioView='cdm' + sub-tab `CDM_SUB_TAB_KEYS.dataQuality`
(`.../data-mapping/tabs/DataMappingTabs.tsx:64-67`, `CdmStudioTabs.tsx:20-22,132`); the DQ view renders `data-quality-table` (`.../data-mapping/tabs/DataQualityTab.tsx:248`, cols incl.
"Suggested Fix"). Presence of `data-quality-table` after `Review failure` = fixed; absence = pre-fix bug (button no-op when only table-level checks fail). **Confirmed in:** 2026-07-10 prep
of ticket 1216258734262282 (PR prophecy-frontend#13203).

## Job editor — "Problems"/diagnostics footer badge is IDE-level, not gem-dialog-scoped  (added 2026-07-10)
`diagnostics-drawer-toggle-button` (also `footer-drawer-diagnostics-button`) lives in the persistent IDE footer bar (`prophecy-frontend/frontend/core/src/common/Footer/IDEFooterDrawer.tsx`,
tab `title:'Problems'`), shared by Job and Pipeline editors. Its `data-error` attribute (`true`/`false`) reflects `errorLogs.length > 0` across the WHOLE graph and is readable without
opening any gem dialog — confirmed against ticket 1216387457090613's Loom, which shows the bottom "Problems" panel listing per-gem schema errors (`Email_2`, `Slack_1`: `PStringPropertySpec()
... Expected a 'String' type, but 'MapKind' was encountered`) directly on the canvas. **Selectors:** `e2e-tests/pageObjects/pipelineEditor/spark/gems/pipelineEditorNode.ts:226,229`
(`data-error='false'`/`'true'` variants), `e2e-tests/pageObjects/pipelineEditor/spark/pipelineEditor.ts:452-463`.

## GraphNode "Open" affordance is Playwright-clickable without a real hover  (added 2026-07-10)
`packages/ui-v3/src/Graph/GraphNode.tsx:166-171,726-734` renders `<OpenButton><span onClick={onOpenClick}><Text>Open</Text></span></OpenButton>` for every canvas node (Job + Pipeline). It's
CSS hover-revealed (not `display:none`), so Playwright's `.click()` actionability (which checks visibility, not opacity) succeeds headlessly even without a preceding `hover()` — no need to
replicate qa's `hoverWithRetries` for a scripted driver click. qa's own `//*[text()='Open']` xpath (`e2e-tests/pageObjects/job/jobEditorHome.ts:334`) is accurate.

## SQL IDE graph: reading node/VG ground truth  (added 2026-08-30)
Pipeline URL shape `/metadata/sql/<projectId>?entity=pipeline&name=<pipelineName>`
(e.g. staging project 96845, pipeline `testing_2`). Node kinds: `.react-flow__node-gem`,
`.react-flow__node-subFlow` (visual group). Ports: `.react-flow__handle` with `data-handleid`,
`data-handlepos`, class `source`/`target`. Insert a gem: hover the port handle -> click the scoped
`[data-id="<nodeId>"] [data-test-id="port-insertion-handle-output"]` (unscoped matches every gem ->
strict-mode violation) -> choose "Insert into the flow" or "Add as a separate path" -> pick from the gem
palette (`[data-test-id="process-menu-gem-<name>-dropdown-item"]`, e.g. `...gem-aggregate-dropdown-item`).
Off-viewport nodes are unmounted by ReactFlow virtualization — a missing `.react-flow__node` does NOT mean
the gem was deleted; check `.react-flow__edge` `aria-label` ("Edge from <id> to <id>") or the store.
Staging shows a blocking "Some connections need you to sign in again" modal on pipeline open — dismiss with
"Remind me later" (non-destructive).

## Vertical-app (Professional / Finance) monitoring + project routes  (added 2026-08-31)
Monitoring page: `<base>/<vapp>/monitoring?observationTab=<deployed-projects|run-history|scheduled-pipelines>`
(`prophecy-frontend/frontend/core/src/common/url.ts:208` `vAppRouteMap.Monitoring`, tab keys in
`pages/Observation/SQLPipeline/tabs.ts`). `scheduled-pipelines` tab is hidden in vertical apps.
Project workspace: `<base>/<vapp>/project/:uid?entity=pipeline&name=<pipelineName>`
(`vAppRouteMap.Project.Detail`). Project listing `<base>/<vapp>/projects`.
Vertical-app **ProjectCard has no data-test-id of its own** (`pages/VerticalApps/ProjectListing/ProjectCard.tsx:237`
`<StyledCard onClick=...>`) — to open a project from the listing, locate
`[data-test-id="project-card-pin-button"]`, walk up to the first ancestor wider than 300px and click that box.
Transpiler in vertical apps is reached from the left nav `vertical-nav-import-button` →
`<base>/<vapp>/transpiler/listing` → `listing-import-bundle-button`; the literal path
`/<vapp>/transpiler/import` redirects to the vApp home.
**Transpiler is blocked in Finance by design** — `TranspilerRouteGuard`
(`frontend/core/src/router/PrivateRoutes.tsx:316-324`) redirects `useIsFinanceVerticalApp()` to the vApp home.
**Confirmed in:** 2026-08-31 verification of ticket 1217878205085377 (demo.cloud.prophecy.io, v4.2.11).


## SQL orchestration canvas: add/open/wire gems + read runtime logs  (added 2026-09-23)
- Add gem: `[data-test-id="process-menu-gem-category-<cat>-button"]` → `[data-test-id="process-menu-gem-<kind>-dropdown-item"]` (kinds seen: `sqlstatement` (custom), `orchestrationsource`/`orchestrationtarget`/`dataset` (source/target), `limit`,`filter` (prepare)).
- Open gem: click `//*[text()='<label>']/ancestor::*[contains(@class,'node-container')]//*[@data-gemtype and contains(@class,'gem-node-wrapper')]` then its `//*[text()='Open']` (`pipelineEditor.ts:720-721`). Double-clicking the label enters rename mode instead.
- Auto-connected edge after adding a gem can be a ghost (`.port-with-ghost-edge`) → run fails `HANA Target accepts only 1 input channel but got 0`; drag `.react-flow__handle-right` → `.react-flow__handle-left.target`.
- Runtime logs: footer icon bottom-left (≈69,855) opens Problems/Runtime Logs drawer; aria-labels `Expand logs`, `Close drawer` (never `Clear all logs`). Step rows expand via chevron ~60px left of the step name.
- External Source/Target wizard tabs: Type → Target/Source location (connection, Schema/Name are contenteditable, not inputs) → Properties (`Skip if zero input rows` checkbox, `SqlDatasetPropertiesUI.tsx:212`) → Write options (Write Mode dropdown, Parallelism, Rows Per Insert). Source "Read Using" select `component-properties-properties-pathselection-select` → `Query` for ad-hoc COUNT read-backs; preview refreshes only after gem ▶ (top-right of dialog).

## Reading any IDE file verbatim: use the Monaco model, not the DOM  (added 2026-09-21)
Monaco virtualizes lines, so scraping `.monaco-editor` innerText silently truncates long files.
`window.monaco.editor.getModels()` -> find by `uri` (e.g. `file:///primary-<project>/dbt_project.yml`,
or `file:///out` for an open gem's expression editor) -> `getValue()` returns the whole file.
`setValue()` on `file:///out` also works for authoring a SQLStatement gem's SQL.


## New SQL (P4A) project on staging: the full create-to-runnable path  (added 2026-09-21)
`/metadata/create/project` -> `project-detail-form-name-input` -> `project-type-change-language-button` ->
`project-type-sql` -> Continue INSIDE `project-type-dialog` (its own
`[data-test-id="project-type-dialog"] [data-test-id="project-type-change-language-button"]`) -> `sql-provider-select`
defaults to Databricks -> `create-project-continue-button` -> Git step REQUIRES a credential; choose
"Prophecy Managed Git Credentials" to avoid needing an external repo -> `create-project-complete-button`.
Lands on `/metadata/sql/<id>` in read-only main: `readonly-banner-checkout-branch-button` ->
`git-checkout-branch-select` input -> `checkout-branch-form-checkout-button`. A `fabric-selection-dialog` then appears.

**Default rule (added 2026-11-19):** every new project uses Prophecy-managed git unless the user explicitly asks for
something else. The option is always there, for every template: if the Git step only shows personal credentials, type
`Prophecy Managed` into `git-connect-credentials-select` (the list is filter-first). Never pick a personal credential or
"Connect Git", and never report that a new project "needs GitHub credentials". If the usual test project is broken,
create a new Prophecy-managed one; don't borrow someone else's or an automation project (e.g. `Automation_*_whitelisted`)
without asking.


## Authoring mock data with special-character columns in a P4A model  (added 2026-09-21)
A model's code view refuses edits ("error on model graph and the code is stale") until the graph is valid, so author
via the canvas: Custom -> `process-menu-gem-sqlstatement-dropdown-item`, open the node (real Playwright dblclick to
raise the hover layer, then click its "Open"), set `file:///out` to
``SELECT * FROM VALUES (...) AS t(`Inmt Id`, `$FV Bent`, `zip code`, ...)``, Save, then drag
`.react-flow__handle.source[data-handleid=...]` onto the TargetModel's `.react-flow__handle.target`
(`browser_drag` works; synthetic events do not). Saving auto-renames the gem (e.g. to `embedded_value_records`).

## Reading a data preview's full column list  (added 2026-09-21)
`[data-test-id="interim-icon-button"]` opens the interim/data preview for a port; on an edge, click the small chart icon
at the edge midpoint. The footer reports `<n> Columns` / `<n> Rows` / `Last run: <n>s` — the column COUNT is reliable
even though headers are horizontally virtualized. To enumerate every header, find the scrollable grid
(`scrollWidth > clientWidth`) and step `scrollLeft` while accumulating `th,[role=columnheader]` text into a Set.
Tab/newline inside a column name collapse to a space in innerText — trust the count, not the rendering.


## Spark (PySpark) pipeline: create -> attach cluster -> Script/Target  (added 2026-09-21)
New Spark project defaults to fabric `demoFabric` whose credentials are expired; switch via `attach-fabric-dropdown`
-> `[data-test-id="fabric-selection-select"]` (type to filter) -> pick a cluster row from "Clusters accessible to me".
Attach takes ~40s; the dropdown label flips to "<cluster> (<fabric>) - Cluster attached".
Gem menu ids differ from SQL: `workflow-menu-category-<source/target|transform|join/split|custom>-button` and
`workflow-menu-<Script|Source|Target|Lookup>-dropdown-item` (NOT `process-menu-gem-*`). Run = `canvas-execute-button`.
Script gem: signature `def Script(spark, in0: DataFrame) -> DataFrame`; to use it as a SOURCE delete the in0 port with
`[data-test-id="port-schema-delete-button"]` (select the port row first) — an unconnected port errors the graph and
Run silently no-ops. Body assigns `out0`; the gem auto-renames itself from the code (e.g. `create_dataframe_with_sample_data`).
Target gem: New Dataset -> name -> format (search "delta") -> `new-dataset-next-button` -> Location (a dbfs path for
file-based Delta) -> Properties (Write Mode select: overwrite/error/append/ignore/merge/scd2 merge) -> "Create Dataset".

## SQL IDE: triggering the materialized-input-port CTAS (prophecy-orchestrate `materializeAtInputPorts`)  (added 2026-09-23)
FE sends `materializeAtInputPorts` on (a) gem-dialog ▶ run (top-right ▶ inside gem dialog, ≈(1661,36)), (b) cold Fast Run on Reformat, (c) Pivot fetch-values (`frontend/core/src/common/sqlIde/execution/utils.tsx:228` `computeMaterializeAtInputPorts`). Evidence = input-port panel in the dialog's Data drawer renders (click its `Run` if "Data not loaded yet").


## SQL IDE independent read-back without warehouse creds  (added 2026-09-23)
RunQuery gem supports only external systems (Oracle/MSSQL/…), not Databricks, and has no output port. For read-back add a Table source (`process-menu-gem-dataset-dropdown-item`) in a separate pipeline → pick table in `[data-test-id="sql-dataset-selector-table"]` → Preview tab → footer `N Columns M Rows`; headers via `[role=columnheader]` textContent (keeps leading/trailing spaces).


## Spark IDE: catalog-table Source/Target dataset flow  (added 2026-09-23)
`workflow-menu-category-source/target-button` → `workflow-menu-Source|Target-dropdown-item` → Open → New Dataset (name) → Catalog Table tile (≈311,312) → Next → force-click the `Use Unity Catalog` checkbox → Catalog/Schema/Table comboboxes (type, click visible exact item; new table = type + Enter) → Next (Properties: `Provider delta`, `Write Mode error` default) → Next → Create Dataset. Run via `button[aria-label="Execute Workflow"]`; failures only visible in footer Problems/Runtime Logs (no toast).

## Git import / remote flows: routes, test-ids, where the server message lives  (added 2026-09-27)
Import: `/metadata/create/project?projectType=imported`. Saved creds: `git-connect-credentials-select` → `git-repositories-select` (type URL → "Add new repository"). Unsaved creds: `git-connect-git-account-button` → toggle `//*[text()='Save for future use']/../preceding-sibling::button[1]` off → `other-git-form-connect-button` → free-text `git-repositories-repository-url-input` → `create-project-continue-button`. Continue/repo-select fire `checkGitConnection` → returns only `operation_id`; the real error arrives on `wss://…/api/mdws/wsCompressedSubscription/*` as `event.data.asyncEvent.graphQlResponse.errors[].message` (gzip frames). UI shows "Connection Failed" + toast; full text via `show-more-details-button`. Project detail = `/metadata/entity/projects/<id>` (plural); menu `project-detail-menu-button` → "External Git Config" / "Validate Git Token" (`checkGitTokenValidity`). SQL IDE deps: `project-options-more-options-button` → `sql-header-dependencies-dropdown-item`; Git URL field is editor `git-url-config-input` (not an input); fetch happens on "Reload and save", error comes as LSP `properties/publishDiagnostics` on `$.sql.metainfo.dependenciesContainer`. Source: ticket 1218041445877095 run.

## SQL (4.x) project creation for Snowflake + Export Compiled Code  (added 2026-09-29)
`/metadata/create/project?projectType=new`: template "Prophecy for Analysts" = Databricks provider (fabric list has no Snowflake). Snowflake needs Template **Custom → Change → SQL → Provider Snowflake** + external Git creds (Simple/Normal). Fabric attach: header dot (≈1446,89) → select fabric → `Attach Cluster`; Snowflake OAuth fabrics prompt "Connect to Snowflake" (user must complete OAuth).
Each pipeline compiles to ONE model `models/<pipeline>/<pipeline>__<ai_name>.sql` (CTE per gem); target Table gem → `materialized: table` + alias; no target → `ephemeral`.
Export: project header `…` (≈257,89) → `sql-header-export-compiled-code-dropdown-item` → `export-compiled-code-dialog` (Project/Pipeline/Model radios, `export-compiled-code-pipeline-select`, `export-compiled-code-model-select`) → "Download .zip file" → `POST /codeexport`; error toast `export-compiled-code-toast-error`. Capture with `page.waitForResponse('/codeexport')` + `waitForEvent('download')`.

## SQL git rollback / restore surfaces (added 2026-09-29)
Normal/Fork git: footer `Commit Changes`/`Merge Changes` → git flow dialog. Commit history rows carry `branch-table-reset-commit-button` (aria "Rollback to this commit") → confirm dialog button `Rollback`. With 0 uncommitted files the dialog opens on **Merge** step (`useMainBranchRollback` → page reload); with uncommitted files it opens on **Commit** step (`CommitStep.tsx` `useResetCommit` → toast only, no reload). If history table is empty, toggle `commit-step-code-changes-switch` off. Rollback = new commit `Reverted to '<msg>' ,commit hash : <sha>`.
Simple mode: header `publish-flow-publish-button` ("Save to Draft") → "Save to version history" dialog (input + `Save`); `version-dropdown-more-button` → "Show version history" → expand `Draft` → hover row → `version-browser-options-button-<fullsha>-button` → `restore-version-dropdown-item` (disabled on latest, tooltip "Cannot restore latest version"). Model entity disabled in Simple Add Entity.
Entity editors: rename gem = dblclick label → `graph-node-rename-input`; params = `project-parameter-badge` (tabs `tabs-trigger-button-projectVariables|pipelineParameters`, `sql-pipeline-config-add-parameter-button`, `value-dropdown-type-input`, `dialog-save-button`); schedule = `ide-header-options-more-options-button` → `ide-header-options-schedule-dropdown-item` (`schedule-pipeline-name-input`, `schedule-pipeline-frequency-select`, `schedule-pipeline-save-button`, then "Save without enabling"; Simple adds "Publish Now / Later"). Function: `function-editor-description-textarea` + monaco. Skill: `skill-description-textarea`. Seed data only editable via Code view search → "rb_seed.csv" file hit → close `sql-dataset-config-close-button` → monaco. Doc template = upload (file chooser) + slate rich-text editor.

## Snowflake pwd-auth warning surfaces (4.2.12)  (added 2026-10-04)
Banner `snowflake-pwd-auth-banner` (+ `-review-button`, close `alert-close-button`); dialog `snowflake-pwd-auth-dialog` (`-remind-later-button`, `-review-button`); list alerts `snowflake-pwd-auth-fabrics-alert` / `snowflake-pwd-auth-connections-alert`; Migrate `fabric-config-migrate-<id>-button` → `/metadata/entity/fabrics/<id>/providers#snowflake-authentication`; form alert `snowflake-form-pwd-auth-alert`, select `snowflake-form-auth-method-select`. Snooze keys `snowflake.pwdAuthDialog.dismissedAt.<uid>` / `snowflake.pwdAuthBanner.dismissedAt.<uid>` (24h). Staging data: prakharmartand team has 6 unified pwd Snowflake fabrics; pwd Snowflake connection on shared_team fabric 13374. Source: prophecy-frontend `common/Fabric/SnowflakePwdAuthBanner/`.

## SQL IDE — Stored Procedure gem + gem-dialog Ports panel  (added 2026-10-05)
**Where it exists:** Stored Procedure entities/gems only in BigQuery or Snowflake SQL projects (`pages/Metadata/EntityDetail/ProjectDetail/index.tsx:356` `showStoredProcedures={isBigQuery || isSnowFlake}`); Databricks palette has only `runstoredprocedure` (deprecated tooltip "RunStoredProcedure is deprecated. Use the StoredProcedure gem instead.").
**Add:** (a) Custom palette `process-menu-gem-storedprocedure-dropdown-item` (BigQuery), or (b) project browser Add Entity → Stored Procedure → then hover row → `entity-tree-add-node-to-graph-button` ("Add to Pipeline").
**Ports panel selectors:** `ports-add-port-button` (Add Port), `ports-add-port-icon-button` (header +), `ports-edit-mode-button` (pencil → edit view), `ports-edit-view-delete-button` (hover-revealed, visibility:hidden until row hover). Ceiling tooltip text: `This gem supports only one <input|output> port` / `This gem supports up to N <side> ports` (`common/utils/misc/ports.ts getPortCeilingTooltip`).
**Canvas new-port handle:** `.react-flow__handle[data-handleid="new-port-id"]` (class `add-new-port-handle`) renders only while a connection drag is in progress AND every existing input is connected (`packages/ui-v3/src/Graph/GraphNode.tsx:514`). Synthetic `pointerdown/mousedown` on source handle + `pointermove/mousemove` on document drives it; toast "You are about to add a new port to the gem".
**Over-limit fixture:** Code view (Python SDK) accepts `output_ports = ["out0", "out1"]` inside a `Process(...)`; edit via `monaco.editor.getEditors()[0].executeEdits`.
**Confirmed in:** 2026-10-05 ticket 1217855686627212 (staging project 100242).

## SQL Analysis app: FileUpload widget bind + key read-back  (added 2026-10-06)
**From:** SQL project pipeline tab → `+ Create Analysis` (name, data source = pipeline) → app editor `?entity=App&action=edit`. **Add widget:** `Data Integration` → `File Upload` (palette item onClick adds; drag not needed — `common/AppBuilder/components/WidgetSelector.tsx`). **Bind:** Inspect → `*Table` select lists the pipeline's table-source gems as `<alias> (<sourceName>)`. **Read-back:** Code view → `apps/<app>.json` `properties.sourceId` (frontend form, `.`→`__`, `getTableId` in `pages/Sql/BusinessApps/constants.tsx:120`) and `apps/<app>.py` `source = "..."` (sources.yml form). App diagnostics ("Error generating business app code…") show ONLY in Code-view Problems; footer `footer-drawer-diagnostics-button` count is project-wide. Run app = ▶ in app editor → WS `pipelineRunNow {isAppRun:true, diagnosticFiles:[...]}`.
**Confirmed in:** 2026-10-06 ticket 1218372080174356 (staging project 100581).

## SQL Business-App File Upload: drive upload + capture appRunNow overrides  (added 2026-10-08)
Widget file input = `input[type=file]` inside `[class*=app-builder-widge]` whose parent text has "Replace <table>." (analysis view also has 2 page-level inputs — skip them). Inject: `DataTransfer` + `new File([csv],name)` → `inp.files=dt.files` → `change` event → upload dialog (Location/Properties/Preview/Done). Dialog schema defaults to `qa_orchestration`; pick schema by scrolling the list up (typing doesn't filter). Evidence: hook `WebSocket.prototype.send`, read `appRunNow.params.overriddenTables` (`[{table:{tableSourceName,tableName},value:{database,schema,name}}]`). Canvas drop = dispatch `dragenter/dragover/drop` DragEvent with same DataTransfer on `.react-flow__pane`. Source: `pages/Sql/BusinessApps/AppCanvas/InstanceFormProvider.tsx`, `pages/Sql/DragDropUploadHost.tsx`.

## SQL IDE file upload + capture downloads without saving  (added 2026-10-13)
Pipeline canvas → Source/Target menu → "Upload File" holds an `input[type=file]`; set it directly (Chrome ext `file_upload` on find-ref) — never click "Upload Another" (opens native picker). Wizard: Location (catalog/schema/table) → Properties (override inferred Bigint→String to keep leading zeros) → Preview → Done. Cluster must be attached (status dot top-right → Attach Cluster); it detaches when a pipeline tab opens or after reload.
Chat Table Preview dialog download: hook `URL.createObjectURL` + `HTMLAnchorElement.prototype.click` (skip blob:/data: hrefs) to read the CSV text in-page with no file saved.

## SQL Code view: what triggers code-to-visual + typing YAML safely  (added 2026-10-24)
Typing in a Code-view file only sends `properties/didChange` (no recompile). Code-to-visual (unplan) runs on `properties/didSave` = **Cmd+S** or switching Code→Visual; switching files can also flush a pending file. Real keystrokes persist (executeEdits does not): first `monaco.editor.getEditors()[0].updateOptions({autoClosingBrackets:'never',autoClosingQuotes:'never',autoIndent:'none',quickSuggestions:false})`, then Cmd+A + type flow-style YAML on one line. Position cursor with `editor.setPosition/setSelection` (not an edit) then type/BackSpace.
Pipeline clone = pipeline tab `…` (top-right of canvas) → Duplicate Pipeline (name + Folder picker with Add Folder). Code-tree row hover icons: Add folder / Add file / Delete (confirm dialog).

## Create non-Databricks / fan-out SQL projects fast: GraphQL `addProject`  (added 2026-11-19)
- Wizard alternative: in-page GraphQL `addProject` (team, provider, fabric, Simple mode). `versionControlMode: Advanced` (+ branch e.g. `dev_a6`); `Normal` rejected. `providerType: snowflake` gives a real SF project when the "Prophecy for Analysts" UI silently creates Databricks (team exposes only DBX fabrics); same trick for In-Memory (ProphecyManaged). Attach fabric from the DataBox fabric dropdown after.
- UI path (uitesting): Create project → SQL → provider Snowflake/BigQuery/In-Memory → Git Prophecy-managed → opens read-only `main` → checkout `dev` → fabric pre-selected → Save. These are model-only projects (Add Entity → Model → Table).
- New projects lack `prophecy_basics` → Package Hub > "Use Package" before DataCleansing/DynamicSelect.
- String pipeline params are stored pre-quoted: `{{ var('p_cat') }}` works, `'{{ var('p_cat') }}'` → ParseException.
Observed staging/regression/uitesting 2026-11-16..19.


## Copilot / V4-agent surfaces + team AI settings  (added 2026-11-19)
- Team settings: `/metadata/entity/teams/<id>/advanced` (NOT `/metadata/teams/<id>` = 404); switches `copilot-enable-switch`, `copilot-agent-v4-switch`. Create team `/metadata/create/team`; list `/metadata/entity/user/teams`. Only team-admin + cluster-admin toggle ("You are not authorized to update copilot settings."). User `copilotEnabled` = ANY of the user's teams on.
- Gem "..." menu, Copilot on: Add to AI/Explain/Fix/Label (`node-copilot-option-<name>-dropdown-item`); V4-only: Add to AI only.
- Multi-select = drag a box (shift+click doesn't); box over a gem inside a VisualGroup doesn't pick it.
- Model graph AI "+" `copilot-node-port-add-button` only on a FREE output port (cut edge to TargetModel); `port-insertion-handle-output` = plain palette "+".
- Delete pipeline: hover in project browser → trash → "Are you sure you want to delete <name> ?".
Observed regression1 4.2.14 2026-11-19.


## Data Explorer "Get total row count" (file sources, 4.2.14)  (added 2026-11-19)
Footer `N Columns 10,000 Rows in sample` + pill "Get total row count" → "Fetching row count..." → `N Total Rows` + refresh icon. Pill only when preview hits 10,000 rows / truncated; hidden in Run History ("See logs"). WS: `selectiveRecordsCount` → `numRecords`. Canvas port hint = compacted total ("20K rows"). Observed regression + demo 2026-11-18/19.


## SQL IDE Table gem: Location → Properties → Preview  (added 2026-11-19)
Add Entity → Table (or select a gem → New Table): Location (catalog/schema/table or manual-entry toggle) → Properties → Preview. Auto-label spinner `data-test-id="auto-label-in-progress"`. Palette drag may not add gems: select the source Table, then click the gem in its menu to add it connected. New tabs may have a different viewport (clicks scale ~1.5×) → prefer `find`/element refs. Observed uitesting 4.2.13 2026-11-16.
