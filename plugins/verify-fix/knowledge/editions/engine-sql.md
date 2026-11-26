---
name: engine-sql
description: SQL engine slice: SQL IDE / models / dbt surfaces and selectors, SQL fabrics, lineage, observable signals, Fusion vs dbt-CLI logs, SQL pitfalls. Not for Spark pipelines (engine-spark.md) or edition shells.
last_verified: prophecy-frontend@30613fb16f 2026-11-23
---
# Engine: SQL  (SQL IDE / models / dbt)  — verify-fix

Loaded when a ticket resolves to the **SQL execution engine** (not Spark). Pinned to product
`releases/v4.2.9` across all three repos (verified HEAD on that branch 2026-06-22). Compose with
`_shared.md` (always) + the edition file (`standard-others.md` / `professional.md` /
`structured-finance.md`). See `ROUTER.md` for the composition rule (≤3 slices). For the Spark
counterpart see `engine-spark.md`.

## Purpose

SQL engine = dbt-style projects: **models, seeds, macros, snapshots, data tests** authored in a
visual+code IDE, compiled to SQL, executed against a SQL **fabric** (warehouse). This file gives
detection signals, the IDE surfaces + stable selectors, the SQL fabric matrix, the lineage
endpoints, the observable-signal table for a SQL fix, the qa page-objects/scenarios, and SQL-area
pitfalls. It is detection + selectors, not a source dump.

---

## Detection

Resolve to SQL when ANY confident signal hits (mirror of `ROUTER.md` engine table):

| Signal | Where | Source (verified) |
|---|---|---|
| URL `/<base>/sql/<uid>` (e.g. `/metadata/sql/<id>?entity=model`) | ticket env URL | `prophecy-frontend/.../pages/Sql/index.tsx` |
| PR dir `frontend/core/src/pages/Sql/` | PR diff | dir exists (Graph/, Macro/, Editor/, InterimDataDrawer/ …) |
| qa dir `pageObjects/fabrics/sql/` or `pageObjects/pipelineEditor/sql/` | PR / qa | `e2e-tests/pageObjects/…` |
| backend `CodeLanguage = sql` | backend codegen | `AspectsValues.scala:1356-1358` (`sql`, fileExtension `sql`) |
| route `/editor/sqlEditor/*` or `/lineage/sql/*` hit | network | `prophecy/modules/app/conf/routes:310-357` |

Enum anchors: `FabricProviderType.SQL = 'SQL'` (`prophecy-frontend/frontend/core/src/common/Fabric/types.ts:9`,
enum at `:7-13`); `SQLFabricProviderType` (`types.ts:15-19`: `SQL`, `Orchestration`,
`OrchestrationWithPython`). SQL warehouse sub-types: `SQL_PROVIDER` enum
(`frontend/core/src/constants/sql.tsx:1-7`: `bigquery`, `databricks`, `snowflake`, `trino`, `redshift`).
Backend codegen split: scala/python → Spark, **sql → SQL** (`AspectsValues.scala:1376`,
`BackEndCodeLanguage.values` `:1408`).

---

## IDE surfaces & selectors

Frontend root `frontend/core/src/pages/Sql/` — entry `index.tsx` (providers: LSP/Execution/Graph),
`Canvas.tsx` (canvas layout), `Container.tsx` (Redux state), `CodeView.tsx` (code/file tabs).
dbt file types: `FileTypeEnum` (`pages/Sql/types/index.ts:549-567` — `Model`, `Snapshot`, `Seed`,
`Macro`, `SingularDataTest`, `GenericDataTest`, `StoredProcedure`); extension map
(`types/index.ts:573-593`: Model/Snapshot/Macro→`.sql`, Seed→`.csv`).

| Surface | Component (frontend) | Stable selector (`data-test-id` preferred) | Source line |
|---|---|---|---|
| Project-lineage menu item | `HeaderOptions.tsx` | `sql-header-project-lineage-dropdown-item` | `pages/Sql/HeaderOptions.tsx:166` |
| Dev settings menu item | `HeaderOptions.tsx` | `sql-header-dev-settings-dropdown-item` | `HeaderOptions.tsx:202` |
| Lineage run button | `LineageExecutionButton.tsx` | `lineage-execution-run-button` | `pages/Sql/Graph/LineageExecutionButton.tsx:90` |
| Lineage run dropdown | `LineageExecutionButton.tsx` | `lineage-execution-dropdown-button` | `LineageExecutionButton.tsx:119` |
| Interim data icon (gem) | `InterimIcon.tsx` | `interim-icon-button` | `pages/Sql/Graph/InterimIcon.tsx:195` |
| Macro selector dropdown | `MacroInstance.tsx` | `macro-instance-select` | `pages/Sql/atoms/MacroInstance.tsx:163` |
| Seed CSV run button | `CSVEditor.tsx` | `csv-editor-run-seed-button` | `pages/Sql/Editor/CSVEditor.tsx:54` |
| Seed CSV table | `CSVEditor.tsx` | `csv-editor-table` | `CSVEditor.tsx:141` |
| Dialog footer data toggle | `SqlDialogFooterControls.tsx` | `sql-dialog-footer-data-button` | `pages/Sql/SqlDialogFooterControls.tsx:17` |
| Schema footer column count | `SqlSchemaFooter.tsx` | `sql-schema-footer-column-count` | `pages/Sql/SqlSchemaFooter.tsx:52` |
| Last-run duration footer | `SQLDialogFooter.tsx` | `sql-dialog-footer-last-run-duration` | `pages/Sql/SQLDialogFooter.tsx:46` |
| Attach-cluster button | `AttachClusterButton.tsx` | `sql-attach-cluster-button` | `pages/Sql/AttachClusterButton.tsx:273,558` |

Authoring locations: macros `pages/Sql/Macro/MacroEditor.tsx` + `Macro/utils.ts`
(`getMacro`, `getMacroInputPorts`); seeds `pages/Sql/Editor/CSVEditor.tsx` +
`Configuration/SqlDatasetConfiguration/`; interims `pages/Sql/InterimDataDrawer/`;
lineage view `pages/Sql/Graph/LineageView.tsx:18-60`.

**qa page-object methods** (`e2e-tests/pageObjects/pipelineEditor/sql/modelsEditorSQL.ts`):

| Method | Line | Purpose |
|---|---|---|
| `addComponentSQL()` | 1505 | Add any gem by category/type (generic) |
| `addSQLJoin()` / `addSQLAggregate()` | 1489 / 1481 | Add Join / Aggregate gem, wait compile |
| `addMacroDetails()` | 1287 | Create macro (desc/columns/expression) |
| `clickInterimSQL()` | 2228 | Open interim/preview data for a gem |
| `clickModelsExecuteButton()` | 1099 | Click run; measure time-to-toast |
| `executeSQLModel()` | 1109 | Run model w/ pass/fail validation + metrics |
| `waitForModelRunToComplete()` | 410 | Wait run, read pass/fail toast |
| `codeView()` | 1004 | Switch to code view, time compilation |
| `verifyEntityData()` | 1342 | Validate seed/macro rows vs expected |

Selectors inside `modelsEditorSQL.ts`: run button `//button[@aria-label='Execute Job']` (`:145`);
interim chart icon `@data-icon='chart'` (`:153`); interim row `@data-test-id='row-{index}'` (`:160`);
dependencies menu item `sql-header-dependencies-dropdown-item` (`:188`). Gem page-objects live under
`pageObjects/pipelineEditor/sql/gems/` (joins/splits, parsers, prepare/transform, sources, custom
macros, data tests).

---

## Fabrics (SQL)

Creation flows live in `e2e-tests/pageObjects/fabrics/sql/`. Base class `FabricSQLParent`
(`fabricSQLParent.ts`) holds the generic connection fields and `verifySQLFabricBaseDetails()`
(`:31`): JDBC `//input[@name='sqlProvider.providerInfo.jdbcUrl']` (`:24`), user `…providerInfo.user`
(`:25`), password `…providerInfo.password` (`:26`). Each warehouse extends it.

| Provider | qa file / method | Distinct selector / field (verified) |
|---|---|---|
| BigQuery | `fabricTypes/bigquery.ts` · `createSQLBigQueryFabric()` (`:25`) | dataset `//input[@name='sqlProvider.providerInfo.dataset']` (`bigquery.ts:21`) |
| Databricks (SQL warehouse) | `fabricTypes/databricks.ts` · `createSQLDatabricksWarehouseFabric()` (`:209`) | PAT `data-test-id` `sql-databricks-personal-access-token-password` (`:49`); SQL-warehouse checkbox `common-databricks-form-sql-warehouse-checkbox` (`:54`) |
| Snowflake | `fabricTypes/snowflake.ts` · `createSQLSnowflakeFabric()` (`:49`) | account URL `//input[@data-test-id='snowflake-account-url-input']` (`:25`); **DB/schema names are case-exact** — QA fabric uses `QA_DATABASE` / `QA_SCHEMA` (all caps); `qa_database` resolves to a different object. See `../pitfalls.md` §Snowflake-case. |
| Trino | `fabricTypes/trino.ts` · `createSQLTrinoFabric()` (`:18`) | catalog field `genericCatalog` (`trino.ts:40,54`) |
| Redshift | `fabricTypes/redshift.ts` · `createSQLRedshiftFabric()` (`:18`) | class `FabricSQLRedshift extends FabricSQLParent` (`:13`); schema arg (`:13`); uses parent JDBC/user/password fields |

Scenario wrapper: `endUserScenarios/fabrics/sqlFabricsScenarios.ts` (class `FabricScenariosSQL`)
— `createBigQueryFabric()`, `createSQLDatabricksWarehouseFabric()`, etc.

> In-memory mode: flag `sql_prophecy_in_memory_enabled` lets the SQL IDE run without a live
> warehouse. Read default-off in `testFrameworks/e2e-tests/config.ts:369` (`?? false`); default-on
> in `genericUtilities/teamSpecific/others/environmentSettings.ts:68` (`?? true`). If a fix's repro
> needs a real fabric run, confirm this flag in the target env before calling INCONCLUSIVE.

---

## SQL lineage

Backend (`prophecy/modules/app/conf/routes`, `AppLineageController`):

| Line | Route | Method | Observable |
|---|---|---|---|
| 353 | `GET /lineage/sql/project` | `sqlProjectLineage` | project graph (nodes/edges) |
| 354 | `POST /lineage/sql/project` | `sqlProjectLineage` | project graph (filtered/params) |
| 355 | `POST /lineage/sql/indexStatus` | `sqlProjectIndexStatus` | index build state (is lineage ready?) |
| 356 | `POST /lineage/sql/clearIndex` | `clearProjectIndex` | index reset ack |
| 357 | `POST /lineage/sql/pipeline/dataset` | `sqlDatasetColumnLineage` | **column-level** lineage for a dataset |

UI: lineage entered via `sql-header-project-lineage-dropdown-item` (`HeaderOptions.tsx:166`),
rendered by `pages/Sql/Graph/LineageView.tsx:18-60`; column-level mapping types imported from
`@common/lineage/data-mapping/types` (`pages/Sql/types/index.ts:6` — `CDMColumnMapping`,
`CDMColumnMappingApproval`, `DataMappingsContract`). Observable artifacts: the `indexStatus`
response gates lineage (a stale/empty index shows no lineage even when the fix is correct —
capture `indexStatus` before judging); `sqlDatasetColumnLineage` payload is the source of truth for
a column-lineage fix.

---

## Observable signals (SQL fix → evidence)

A verdict needs a concrete artifact tied to the PR change (see `_shared.md` §4 anti-hallucination).

| Fix area | Observable artifact | How to capture | Source path |
|---|---|---|---|
| SQL codegen | generated `.sql` / `validate/graph` response | network on `POST /codegen/getCode` (`routes:248`), `POST /codegen/validate/graph` (`routes:266`); or `generateCodeForCommit` (`routes:322`) | `conf/routes:248,266,322` |
| SQL execution / model run | run pass/fail toast + result rows; last-run duration | run via `executeSQLModel()` (`modelsEditorSQL.ts:1109`); read `sql-dialog-footer-last-run-duration` (`SQLDialogFooter.tsx:46`); toast via `waitForModelRunToComplete()` (`:410`) | qa + frontend |
| Interim / preview data | interim drawer rows for a gem | `clickInterimSQL()` (`:2228`) → `interim-icon-button` (`InterimIcon.tsx:195`); rows `@data-test-id='row-{index}'` | `pages/Sql/InterimDataDrawer/`, `modelsEditorSQL.ts:160` |
| Seed | seed CSV table renders/runs | `csv-editor-run-seed-button` (`CSVEditor.tsx:54`), `csv-editor-table` (`:141`); `verifyEntityData()` (`:1342`) | frontend + qa |
| Macro | macro selectable + ports correct | `macro-instance-select` (`MacroInstance.tsx:163`); `addMacroDetails()` (`:1287`) | frontend + qa |
| Lineage (project/column) | lineage graph nodes; column edges | network `POST /lineage/sql/project` (`routes:354`), `…/pipeline/dataset` (`:357`); UI `LineageView.tsx:18-60` | backend + frontend |
| Lineage index | index ready/cleared | network `POST /lineage/sql/indexStatus` (`routes:355`), `clearIndex` (`:356`) | backend |
| Pipeline create | new SQL pipeline persisted | network `POST /editor/sqlEditor/pipeline/create` (`routes:326`) | backend |

Related SQL-editor routes worth a network watch: `/editor/sqlEditor/regenerate` (`routes:320`),
`/generateCodeForCommit` (`:322`), `/pipeline/rename` (`:324`), `/pipeline/clone` (`:325`),
`/sql/mappings/merged-table/download` (`:348`), copilot `/copilot/autocomplete/sql` (`:431`).

---

## SQL / CDM overlap

`POST /editor/sqlEditor/project/createCDM` → `EditorController.createCDMProject()`
(`prophecy/modules/app/conf/routes:327`) is **SQL-engine-side** — CDM (common data model) projects
are built on the SQL stack. So a Structured-Finance harmonization/CDM ticket is *also* a SQL-engine
ticket: load `structured-finance.md` for the vertical shell **and** read this file for the
underlying IDE/lineage surface. Column-mapping types here (`pages/Sql/types/index.ts:6`) are the
same `data-mapping` contracts the finance harmonize UI consumes. → see **`structured-finance.md`**.

---

## Page objects / scenarios

| Area | File | Key export |
|---|---|---|
| Models/gems IDE | `pageObjects/pipelineEditor/sql/modelsEditorSQL.ts` | `ModelsEditorSQL` (methods above) |
| SQL fabric base | `pageObjects/fabrics/sql/fabricSQLParent.ts` | `FabricSQLParent.verifySQLFabricBaseDetails()` (`:31`) |
| SQL fabric types | `pageObjects/fabrics/sql/fabricTypes/{bigquery,databricks,snowflake,trino,redshift}.ts` | per-provider create methods |
| Nav into IDE | `pageObjects/home.ts` | `goToSQLEditor()` → `ModelsEditorSQL` (`:2941`); `goToSQLPipelineEditor()` → `PipelineEditorSQL` (`:2945`) |
| SQL scenarios | `endUserScenarios/sql/sqlScenarios.ts` | `SqlScenarios`: `createSeed()` (`:76`), `createGemMacro()` (`:50`), `checkInterimAfterGem()` (`:24`), `createANewSQLProjectWithModel()` (`:217`) |
| SQL pipelines | `endUserScenarios/sql/pipelinesSQLScenarios.ts` | `PipelinesSQLScenarios.openAnOrchestrationPipeline()` |
| SQL fabrics | `endUserScenarios/fabrics/sqlFabricsScenarios.ts` | `FabricScenariosSQL` |

> `home.ts` exposes **two** entry points: `goToSQLEditor()` (`:2941`, → `ModelsEditorSQL`, models
> IDE) and `goToSQLPipelineEditor()` (`:2945`, → `PipelineEditorSQL`, orchestration pipeline). Pick
> the one matching the ticket surface. Reuse these scenarios for selectors/flow only (see
> `_shared.md` §5 — full helper-reuse mandate is for E2E authoring, not verification).

---

## Pitfalls

- **Models in SQL project not accessible on wrong branch** (`../pitfalls.md`, 2026-05-29): URL
  `/metadata/sql/<id>?entity=model&name=<model>` shows *"Model not found. The model might exist on a
  different branch…"*. The SQL IDE opens on the user's last-known branch. **Fix:** click the git
  footer button `data-test-id="git-info-footer-button"` → **"Checkout Branch"** → select the right
  branch. qa mirror: `verifyOnMainBranchOnPipelineEditorSQL()` (`modelsEditorSQL.ts:574`) checks the
  read-only banner and `//button[normalize-space()='Checkout Branch']` (`:582`);
  `checkoutBranchOnEditor()` (`:613`) calls `getGit().checkoutFromEditor(branch)`. Before any FAIL
  on a "missing model", confirm the branch.
- **Editing on main is read-only**: on `main`, gem-add is blocked but model *execution* is allowed
  (`modelsEditorSQL.ts:574-596`). A "can't edit" repro on `main` may be expected behavior, not the bug —
  check the ticket's branch.
- **DOM-text substring is NOT evidence** (`_shared.md` §4 / `../pitfalls.md` 2026-05-29): the project
  file-tree sidebar and the lineage/CDM picker read different data sources; a model name in
  `document.body.innerText` can come from the sidebar while the picker shows "none available".
  Snapshot the **specific component** (e.g. the lineage `LineageView`, the interim drawer rows).
- **Lineage gated by index**: empty lineage can mean a stale index, not a broken fix — capture
  `POST /lineage/sql/indexStatus` (`routes:355`) before judging a lineage ticket.
- **graph-controls dropdown intercepted by react-flow** (`../pitfalls.md` 2026-05-29): the SQL canvas
  uses the same react-flow renderer; the bottom-left `graph-controls-dropdown-button` clicks may be
  intercepted — dispatch a synthetic `MouseEvent` as documented there.

Cross-links: `_shared.md` (always-loaded detection + signal taxonomy), `ROUTER.md` (slice
selection), `engine-spark.md` (Spark counterpart), `structured-finance.md` (CDM/harmonize vertical).

## Fusion vs dbt-CLI fallback — Runtime Log strings  (added 2026-09-29)
User-visible (`messageClient.SendProgress/SendWarning`, `prophecy-orchestrate pkg/orchestrator/specs/transformation/model_transform.go`):
Fusion OK = `Compiling Table creation using Faster DBT Parser` + `Compiling select query using Faster DBT Parser` + `Resolved the SQL query`.
Fallback = `Faster DBT Parser failed. Running the model using DBT command` / `Fusion dbt initialization failed; using Python dbt CLI fallback where supported`.
Unsafe = `Fusion warehouse execution failed. The model will not be retried…`. Incremental models skip Fusion by design (`Running incremental model using dbt`).
Independent proof: Snowflake `QUERY_HISTORY_BY_USER` shows render-time `SELECT <expr> AS result` probes (prophecy_basics `evaluate_expression`) + exactly one CTAS.

## DynamicSelect expression probe — fast evidence loop  (added 2026-10-07)
Gem dialog: edit "Enter Custom SQL Expression" input, click dialog run (top-right ▶) → bottom-right interim panel `dynamic_select_<src>` shows selected columns (fresh per run; `NO_COLUMNS_MATCHED` = none/failed probe, failures are silent). Cancel → "Discard Changes" restores config. Staging project 100288 `p_tc08_1218225892021893` (src `export_rename_src`, 7 special-char cols) is a reusable fixture. `\'` in expression → silent NO_COLUMNS_MATCHED on 1.0.18 and #106; use `''`.

## Table Properties auto-infer is Databricks-orchestration only  (added 2026-11-19)
Opening Properties on an empty table auto-fills columns (describe-only, no run) only on a Prophecy/orchestration Databricks fabric. Snowflake/BigQuery/non-orchestration: nothing happens; manual Infer Schema runs a ~25 s warehouse job ("Fetching Data for model…"). Observed uitesting 2026-11-16.
