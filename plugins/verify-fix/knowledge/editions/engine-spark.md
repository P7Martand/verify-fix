---
name: engine-spark
description: Spark engine slice: pipeline/dataset IDE surfaces and selectors, Spark fabrics, interims, observable signals, page objects, Spark pitfalls. Not for SQL IDE / dbt models (engine-sql.md) or edition shells.
last_verified: prophecy-frontend@30613fb16f 2026-06-26
---
# Spark execution engine  (pipeline / dataset IDE)  — verify-fix

Loaded when the engine resolves to **Spark** (see `ROUTER.md`). Spark is the default pipeline
editor: a visual canvas of **gems** (transformations) compiled to Scala/Python, run interactively
against a Databricks/Livy/Synapse/EMR/Dataproc cluster, with **interims** (per-port data samples)
shown after a run. This is the edition-neutral engine slice — compose with `_shared.md` +
`editions/<edition>.md`. Counterpart for SQL is `engine-sql.md`. Pinned to product
`releases/v4.2.9`. Date: 2026-06-22.

> Verify-time scope: read these page objects / scenarios for **selectors & flows**. The
> full helper-reuse mandate applies only to E2E script authoring (SKILL Phase 6).

---

## Detection

Resolve to Spark when ANY of (mirrors `ROUTER.md` Engine table):

| Signal | Source (verified) |
|---|---|
| URL `/ide/pipeline/` or `/ide/dataset/` | nav link `//a[contains(@href, '/metadata/ide/pipeline')]` — `e2e-tests/pageObjects/home.ts:504` |
| PR-touched dir `prophecy-frontend/.../pages/Workflow/` | `frontend/core/src/pages/Workflow/` (Canvas.tsx, GraphView.tsx, Interim/, AttachFabric/) |
| qa dir `pageObjects/pipelineEditor/spark/` or `pageObjects/fabrics/spark/` | ~40 files under `e2e-tests/pageObjects/pipelineEditor/spark/`; 5 under `fabrics/spark/` |
| backend `CodeLanguage = scala \| python` | `AspectsValues.scala:1344` (`scala`), `:1348` (`python`) — both `extends BackEndCodeLanguage` |

Enum ground truth: `FabricProviderType.Spark = 'Spark'`
(`prophecy-frontend/frontend/core/src/common/Fabric/types.ts:7-8`); `CodeLanguage` sealed trait
`prophecy/modules/metadataV2/mclient/src/main/scala/io/prophecy/metadata/client/aspects/AspectsValues.scala:1322`
(cases: `scala:1344`, `python:1348`, `r:1352` front-end only, `sql:1356`). scala/python → Spark
codegen; `sql` → SQL (load `engine-sql.md` instead).

Entry into the IDE in qa: `Home.goToPipelineEditor(language='scala')`
(`e2e-tests/pageObjects/home.ts:2929`) → returns `PipelineEditor`; lands on `/metadata/ide/pipeline`.

---

## IDE surfaces & selectors

Frontend lives in `prophecy-frontend/frontend/core/src/pages/Workflow/`. qa selectors below are
**verified literal strings** (selector house-style: prefer `data-test-id` — see `_shared.md` §3).

| Surface | qa method / locator | Selector (literal) | Source (file:line) |
|---|---|---|---|
| Open IDE | `Home.goToPipelineEditor()` | `//a[contains(@href, '/metadata/ide/pipeline')]//*[contains(@data-icon-name,'Pipeline')]` | `pageObjects/home.ts:504`, factory `:2929` |
| Canvas (react-flow pane) | — | `//*[contains(@class, 'react-flow__pane selection')]` | `pipelineEditor/spark/pipelineEditor.ts:527` |
| Canvas viewport | — | `//*[contains(@class,'flow__viewport') and contains(@class,'flow__container')]` | `pipelineEditor.ts:776` |
| Gem node (any) | — | `//*[@data-gemtype and contains(@class, 'gem-node-wrapper')]` | `pipelineEditor.ts:393` |
| Gem by type | — | `@data-gemtype='{componentName}'` | `pipelineEditor.ts:718` |
| Code/visual toggle | `codeToggle` | `//*[@data-test-id='footer-drawer-code-button']` | `pipelineEditor.ts:405` |
| Visual / Code buttons | `visual` / `code` | `//button[normalize-space()='Visual']`, `//button[normalize-space()='Code']` | `pipelineEditor.ts:414-415` |
| Code editor pane | `editorDataComponent` | `//div[@data-component='Editor']` | `pipelineEditor/spark/code/pipelineCode.ts:43` |
| **Execute (enabled)** | `executeButtonEnabled` | `//button[@aria-label='Execute Job' and not(@disabled)]` | `pipelineEditor.ts:417` |
| Execute (running) | `executeButtonWithLoading` | `//button[@aria-label='Execute Job']//*[@data-icon-name='LoadingD']` | `pipelineEditor.ts:419` |
| Execute (play / stop icon) | `executeButtonWithPlay` / `…CancelOrStop` | `…//*[@data-icon-name='Play']`, `…//*[@data-icon-name='Stop']` | `pipelineEditor.ts:420-421` |
| Execute (pipeline/workflow alt) | `executePipeline` | `//*[(@aria-label="Execute Pipeline" or @aria-label="Execute Workflow" or @aria-label="Execute Job") and not(.//ancestor::*[contains(@class, "gem-node-container")])]` | `pipelineEditor.ts:499-500` |
| Interim button (edge) | `allInterimsWithNumbersSpark` | `//button[@data-test-id='custom-edge-interim-button']/preceding-sibling::*[@rowcountposition]` | `pipelineEditor.ts:561-562` |
| Interim data header | `allInterimsDataHeader` | `//*[contains(text(), 'Data Exploration:')]` | `pipelineEditor.ts:406` |

Gem detail / ports (open a gem by double-clicking the node — `pipelineEditorNode.ts:247`; config
opens as `//div[@role='dialog' and @data-state='open']` `pipelineEditorNode.ts:400`):

| Surface | Locator | Selector | Source |
|---|---|---|---|
| Input handle | — | `//div[@data-handlepos='left']` | `gems/pipelineEditorNode.ts:352` |
| Output handle | — | `//div[@data-handlepos='right']` | `gems/pipelineEditorNode.ts:353` |
| Ports edit mode | `editPortsButton` | `//*[@data-test-id='ports-edit-mode-button']` | `gems/pipelineEditorNodePorts.ts:80` |
| Add port (+) | `addPortsPlusIconTop` | `//*[text()='Ports']/following-sibling::*//*[@data-icon-name='Plus']` | `gems/pipelineEditorNodePorts.ts:78` |

Frontend components a Spark UI-fix may touch: `Canvas.tsx`, `GraphView.tsx`, `InterimAction.tsx`,
`Interim/InterimDataDialog.tsx`, `InterimDataDrawer/`, `RunConfiguration.tsx`, `PipelineFooter.tsx`,
`AttachFabric/` (`AttachFabric.tsx`, `ClusterSelection.tsx`, `ClusterSession.tsx`, `Indicator.tsx`).

---

## Fabrics (Spark)

A **fabric** = a Spark compute provider + creds. Five providers under `pageObjects/fabrics/spark/`.
Each scenario class wraps create/attach. Provider tile chosen via `*Provider` label; creds via
`name='fabricData.creds.<cloud>.*'` inputs.

| Provider | Page object | Distinctive selector (literal, verified) | Create/attach method | Scenario entry |
|---|---|---|---|---|
| **Databricks** | `fabrics/spark/fabricDatabricks.ts` | `data-test-id='common-databricks-form-workspace-url-input'` (`:106` parent ref); PAT `'common-databricks-form-personal-access-token-password'` (`:110`) | `createDatabricksFabric()` `:842`; cluster cfg `processDatabricksClusterDetails()` `:415` | `FabricScenariosDatabricks.newDatabricksFabric(...)` `endUserScenarios/fabrics/databricksFabricsScenarios.ts:28` |
| **Livy** | `fabrics/spark/fabricLivy.ts` | URL `//input[contains(@name, 'url')]` `:55`; Spark ver `//input[@name='fabricData.advanced.sparkVersion']` `:52` | `createLivyFabric()` `:156`; `addNewJobSizeLivy()` `:112` | `FabricScenariosLivy.setupLivyFabric(...)` `endUserScenarios/fabrics/livyFabricsScenarios.ts:11` |
| **Synapse** | `fabrics/spark/fabricSynapse.ts` | `//input[@name='fabricData.creds.azure.clientId']` `:38`; subscription `:49`; container `:51` | `setupFabric` (Azure creds + container) | `SynapseFabricsScenarios.setupFabric(...)` `endUserScenarios/fabrics/synapseFabricsScenarios.ts:11` |
| **EMR** | `fabrics/spark/fabricEMR.ts` | `//input[@name='fabricData.creds.aws.accessKeyId']` `:35`; secret `:40` equiv; S3 bucket `fabricData.bucket` | region via `DropdownElements.genericCarotDropdown` ('*Region') `:122` | `EMRFabricScenarios.setupFabric(...)` `endUserScenarios/fabrics/emrFabricScenarios.ts:11` |
| **Dataproc** | `fabrics/spark/fabricDataproc.ts` | `//input[@name='fabricData.creds.gcp.projectId']` `:29`; Spark env `data-test-id='dataproc-fabric-spark-environment-select'` `:37-39` | `setupFabric` (GCP creds + GCS bucket `:31`, Livy URL `:30`) | `DataprocFabricsScenarios.setupFabric(...)` `endUserScenarios/fabrics/dataprocFabricsScenarios.ts:8` |

Note: on the default e2e env (Standard `/metadata`), fabric **creation** can be gated —
"Fabric Creation is disabled. Please upgrade to Enterprise edition." (`pageObjects/create/create.ts:43`,
see `standard-others.md`). Reuse a pre-existing fabric where possible.

### Cluster-attach flow (in the pipeline editor)
Page object: `pageObjects/cluster/pipelineEditorCluster.ts`. Attach happens via the footer cluster
control; an indicator dot reflects state.

| Step | Locator / method | Selector (literal) | Source |
|---|---|---|---|
| Attach button | `attachClusterAriaLabel` | `//div[@aria-label='attach-cluster'] \| //button[@data-test-id="sql-attach-cluster-button"]` | `pipelineEditorCluster.ts:160` |
| Attach dropdown | `attachClusterDropdown` | `DataTestIDElements.containsDataTestID.replace(/{name}/g,'attach-cluster-button')` | `pipelineEditorCluster.ts:146-147` |
| State = attached | `sqlClusterAttachSuccess` | `//*[@data-test-id='indicator-to-attach-cluster' and @data-state='success']` | `pipelineEditorCluster.ts:142` |
| State = attaching | `sqlClusterAttachInProgress` | `…@data-state='orange'` | `pipelineEditorCluster.ts:143` |
| State = detached | `sqlClusterAttachDisconnected` | `…@data-state='gray'` | `pipelineEditorCluster.ts:144` |
| Orchestrate attach | `attachFabricJobsPage(fabricName, clusterName)` | (method) | `pipelineEditorCluster.ts:368` |
| Wait for auto-attach | `waitForClusterAutoAttach(iterations, wait)` | (method) | `pipelineEditorCluster.ts:699` |

> A green `indicator-to-attach-cluster[data-state='success']` is the single highest-signal DOM
> proof that a cluster attached before a run — capture **this element**, not full-page text
> (pitfalls 2026-05-29). "Clusters created by me" vs "accessible by me" are two menu sections
> (`:164`, `:242`) — confirm the right one if a fix touches cluster listing.

---

## Observable signals  (the evidence-ledger contract — `_shared.md` §4)

A Spark verdict must cite a **concrete artifact tied to the PR change** from this table. No matching
artifact → **INCONCLUSIVE**, never a verdict on inference.

| Fix area | Observable artifact | How to capture | Source path (verified) |
|---|---|---|---|
| Codegen (gem→code) | response of `POST /codegen/getCode` | Playwright network capture on route | `prophecy/modules/app/conf/routes:248` (`CodegenController.getCode`) |
| Graph validation | `POST /codegen/validate/graph` response (diagnostics) | network body | `conf/routes:266`; UI: `getDiagnosticEditorErrors()` `pageObjects/home.ts:1247` |
| Code simplify | `POST /codegen/simplify` response | network body | `conf/routes:265` |
| Interactive run / progress | WS msgs `ProphecyGemProgress`, `ProphecyPipelineProgress`, `ProphecyCodeSubmissionProgress/Complete` | watch editor WS frames | `prophecy/modules/execution/app/io/prophecy/execution/execution.scala:37-91`; WS routes `/editor/jobWs` `conf/routes:314`, `/editor/editorWs` `:312`, `/mdws/wsSubscription/:sessionid` `:240` |
| Interims (per-port sample) | `InterimDiscovered` / `InterimFinal` events; UI edge-interim row count | WS frames + DOM `custom-edge-interim-button` | events `execution.scala:27-33`, handlers `SparkEventListenerManager.scala:182,192`; UI `pipelineEditor.ts:561` |
| Interim push (driver→orchestrate) | `POST /event/interims` payload | network capture | `prophecy-orchestrate/pkg/handler/http/routes.go:54` (`PushInterims`); type `pkg/execution/interim_data.go:8-22` |
| Run status | `RunStatus {RUNNING,ERROR,WARNING,SUCCEEDED}` in run history | `GET /history/pipeline`; per-run logs `GET /history/pipeline/{id}/logs` | enum `prophecy-orchestrate/pkg/models/schedule.go:15-21`; routes `pkg/handler/http/routes.go:59-60` |
| Run logs / error msg | `PipelineRunHistory.ErrorMessage`, `Duration`, `hasRuntimeLogs` | run-history response + logs endpoint | `pkg/models/schedule.go` (`PipelineRunHistory`), logs route `routes.go:60` |
| Fabric/cluster errors | `ErrorCode` value in response body | network body / toast text | `prophecy/modules/common/com/src/main/scala/io/prophecy/api/ErrorCode.scala:9` `INVALID_DATABRICKS_TOKEN`, `:10` `INVALID_FABRIC_CREDENTIALS`, `:11` `CREATE_FABRIC_FAILED`, `:8` `INTERNAL_ERROR` |
| Pure UI / render | exact DOM element / `data-test-id` the diff introduced | component snapshot (never full-page text) | PR diff + `pages/Workflow/` |

> `ErrorCode.scala` is generic (no Spark/codegen-specific codes) — codegen/exec failures surface as
> diagnostics in the `validate/graph` response or as WS error frames, not a dedicated ErrorCode.
> Databricks interactive execution runs Python via the Command Execution API
> (`prophecy-orchestrate/pkg/orchestrator/pyspark/databricks_interactive_session.go:983` `executeCommand`,
> entry `ExecuteWithResults` `:347`) — interims return as Arrow records, not a REST GET.

---

## Page objects / scenarios

| Concern | File |
|---|---|
| Pipeline editor (canvas, execute, interims) | `e2e-tests/pageObjects/pipelineEditor/spark/pipelineEditor.ts` |
| Gem node / config dialog | `pipelineEditor/spark/gems/pipelineEditorNode.ts` |
| Gem ports | `pipelineEditor/spark/gems/pipelineEditorNodePorts.ts` |
| Gem parameters | `pipelineEditor/spark/gems/pipelineEditorNodeParameters.ts` |
| Code view (scala/python/sql) | `pipelineEditor/spark/code/pipelineCode{,Python,Scala,SQL}.ts` |
| Specific gems (join, source/target, subgraph, split…) | `pipelineEditor/spark/gems/{joinSplit,sourceTarget,subgraph}/` (~25 files) |
| Cluster attach | `pageObjects/cluster/pipelineEditorCluster.ts` |
| Fabrics | `pageObjects/fabrics/spark/fabric{Databricks,Livy,Synapse,EMR,Dataproc}.ts` |
| Pipeline scenarios | `endUserScenarios/pipeline/pipelineScenarios.ts` |
| Fabric scenarios | `endUserScenarios/fabrics/{databricks,livy,synapse,emr,dataproc}*Scenarios.ts` |
| Gems scenarios (engine-shared) | `endUserScenarios/gems/gemsScenarios.ts` (see `_shared.md` §5) |

**Gems (transformations) verification surface:** open node (`pipelineEditorNode.ts:247`) → config
dialog (`role='dialog' data-state='open'` `:400`); ports tabs `goToInputPortsTab()` `pipelineEditorNodePorts.ts:415`,
`goToOutputPortsTab()` `:324`, `addPorts(inputOrOutput, n)` `:445`. A gem-logic fix is confirmed by:
(a) the `getCode` response reflecting the change, and (b) the post-run **interim** on the gem's output
edge (row count via `custom-edge-interim-button` `pipelineEditor.ts:561`) — the visible data-side proof.

---

## Pitfalls  (Spark-relevant — full list `../pitfalls.md`)

- **Graph controls dropdown blocked by canvas pointer events** (2026-05-29) — react-flow canvas
  intercepts clicks on `data-test-id="graph-controls-dropdown-button"`; dispatch a synthetic
  `MouseEvent` or `page.mouse.click(x,y)`. Directly relevant to canvas-overlay controls here.
- **DOM text check ≠ component verification** (2026-05-29) — a substring in `document.body.innerText`
  is not evidence; the sidebar and the component under test differ. For Spark, snapshot the **specific
  gem dialog / interim drawer / cluster indicator**, not the page.
- **Parallel agents may capture contradicting evidence** (2026-05-29) — read every `*FAIL*`-named
  screenshot in the run dir before finalizing.
- **Branch matters** — IDE opens on the last-known branch; a pipeline/gem may live on another branch
  (cf. SQL "model not found" 2026-05-29). Check the footer git button before concluding "missing".

Cross-links: `_shared.md` (detection, selector house-style §3, signal taxonomy §4, scenario map §5),
`ROUTER.md` (engine/edition resolution), `engine-sql.md` (SQL counterpart).
