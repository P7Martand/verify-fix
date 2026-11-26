---
name: structured-finance
description: Structured Finance edition slice (/finance): detection, routes, harmonisation / CDM / loan-tape workflow, observable signals, project flags, finance pitfalls. Not for non-finance tickets or Spark (finance renders through the SQL engine).
last_verified: prophecy-frontend@30613fb16f 2026-08-31
---
# Structured Finance / CDM / Harmonisation edition  — verify-fix

Edition slice for the Structured Finance vertical app (base path `/finance`). Loaded
alongside `_shared.md` when a ticket resolves to this edition. Covers the harmonisation /
CDM (Common Data Model) / loan-tape mapping surfaces a QA agent must navigate. Pinned to
product `releases/v4.2.9` (tag `v4.2.9.0`, confirmed in both `prophecy-frontend` and
`prophecy`). Date 2026-06-22.

Replaces the empty stub `<plugin_root>/harmonisation/SKILL.md` (had a
front-matter header, no body). Cross-links: `_shared.md` (detection + selector house-style),
`ROUTER.md` (edition/engine resolution), `../pitfalls.md` (the CDM-picker traps below).

> Vertical apps render through the **SQL engine** (`pages/Sql/`). After resolving this
> edition, also load `engine-sql.md`. Do NOT load `engine-spark.md` for finance tickets.

---

## 1. Detection

Load this slice when ANY of:

| Signal | Source (verified) |
|---|---|
| URL base `/finance/...` | `urlBasePath.ts:6` `FINANCE_BASE='/finance'`; `getBasePathFromUrl` `:9-18` |
| `getProductTypeFromBasePath()` → `Product.Finance` | `urlBasePath.ts:51-56` |
| Vertical-hint keywords | `harmoniz`, `CDM`, `common data model`, `tape`, `loan tape`, `RMBS`, `mapping`, `schema mapping`, `finance` (see `ROUTER.md` keyword table) |
| Backend product type | `UserProductType.Finance` `AspectsValues.scala:225`; `IndustryType.Finance` `:1451` |

Precedence: finance > professional > metadata (mirrors `getBasePathFromUrl`). Keyword hints
on a `/metadata` URL → treat as Finance **candidate**, confirm base path live (Spec #2).
The `/finance` router runs the **vertical-app** route tree, not the enterprise one
(`PrivateRoutes.tsx:961-967`, `useIsVerticalApp` gate).

---

## 2. Route map

Finance uses `VAPP_Private_Routes` with `HistoryRouter basename={productConfig.basePath}`
(`PrivateRoutes.tsx:849`), so paths below are **relative to `/finance`** (e.g. project
detail = `/finance/project/:uid`). Ground truth `common/url.ts` `vAppRouteMap` (`:200-208`)
+ `VAPP_Private_Routes` (`:588-598`); route elements `PrivateRoutes.tsx:699-800`.

| Path (after `/finance`) | Route key | Component | What the screen does |
|---|---|---|---|
| `/` (i.e. bare `/finance`, NOT `/finance/home` — see pitfalls.md) | `VAPP_Private_Routes.Home` (`vAppRouteMap.Home='/'`, `url.ts:14,46,206`) | `HomePage` | Vertical-app landing; "Attach Tape or Docs" / "Get Started" upload entry, Tape Cracking + sector template cards |
| `/projects` | `VAPP_Private_Routes.Project_Listing` | `VAppProjectListingPage` (`PrivateRoutes.tsx:719-727`) | List of finance projects (incl. CDM + harmonisation projects) |
| `/projects/create` | `Project_Create` | `VAppCreateProjectPage` (`:729-741`) | Create-project wizard; `projectType=imported` query var |
| `/project/:uid` | `Project_Detail` | `VerticalAppSqlPageRoute`→`SqlPage` (`:743-751`,`:267-270`) | The SQL workspace/IDE — canvas, harmonisation panel, CDM view, agent chat all live here |
| `/monitoring` | `Monitoring` | `NewObservationHome` (`:758-765`) | Observation/monitoring home |
| `/settings`, `/settings/:tab` | `Settings.home/.tab` | `VerticalAppUserSettings` (`:767-785`) | Vertical-app-flavoured user settings |
| `/sql/:uid` (legacy) | `SQL_IDE` | redirect→`/project/:uid` when `!isVappImportProjectEnabled` (`:753-756`), else `SqlPage` (`:787-797`) | Old SQL IDE URLs redirect to the vertical project URL via `RedirectToVerticalAppProject` (`:280-284`) |

Workspace-URL helper: `getSqlProjectWorkspaceUrl` returns the `/project/:uid` form when
`isVerticalAppRoute()` (`url.ts:600-606`). Don't hand-build IDE URLs for finance — use it.

---

## 3. Harmonisation / CDM workflow (as a QA agent navigates it)

Two distinct surfaces. (A) **Tape-cracking / data-mapping wizard** creates a mapping from an
uploaded source to a target CDM. (B) **CDM authoring view** edits the CDM (tables + DQ
tests). Both render inside `SqlPage` at `/finance/project/:uid`.

### A. Data-mapping (tape-cracking) wizard — `pages/VerticalApps/new-data-mapping-tab/`
Opens as a tab when `isHarmonizationProjectPanelOpen` is true
(`Sql/Execution/types/types.tsx:404`; toggled from `VerticalAppsEntityTabs.tsx:300`,
`CanvasContent.tsx:57`). 3 steps (`stepConstants.ts` `DataMappingStep` / `DataMappingStepIndex`):

1. **Select File** (index 0) — upload or pick an existing source file.
   Selectors (`SelectFileTab.tsx`): `select-file-source-mode-toggle` (`:194`),
   `select-existing-search-input` (`:247`), per-row `select-existing-row-${name}` (`:276`),
   errors `select-existing-file-empty-content-error` (`:136`) / `select-existing-file-load-error` (`:149`).
2. **Review Data** (index 1) — preview/edit inferred schema. Selectors (`ReviewDataTab.tsx`):
   `finance-review-refresh-preview` (`:164`), `finance-review-pane-toggle` (`:188`),
   `finance-review-row-count` (`:236`), `finance-review-column-count` (`:240`),
   `finance-review-properties-dialog` (`:409`), inline edits `finance-review-inline-${field}`.
3. **Select Target Data Model** (index 2) — pick the target CDM. THIS is the "step 3 picker"
   from the pitfalls. Component `new-harmonization-project-panel/SelectTargetDataModelTab.tsx`:
   loading `select-target-data-model-loading` (`:109`), **empty** `select-target-data-model-empty-list`
   with text **"No common data models available"** (`:124-127`), search
   `available-data-models-search-input` (`:162`), no-match `available-data-models-no-search-results` (`:171`),
   list `available-data-models-list` (`:178`). The list is fed by `useCDMProjects` →
   `cdmProjects` GraphQL (`useCDMProjects.tsx`, query `packages/queries/.../cdm/cdmProjectListQuery.ts`).
   Per-row disabled when `project.hasDiagnosticErrors` (`SelectTargetDataModelTab.tsx:183-188`).

   Footer/gates (`NewDataMappingTab.tsx`): create `new-data-mapping-create-button` (`:526`),
   discard `new-data-mapping-discard-button` (`:516`), creating toast `new-data-mapping-creating-toast` (`:462`),
   gate error toasts `new-data-mapping-{file,table,schema,catalog,data-model,infer-schema,create}-error-toast`
   (`:313-427`) with messages in `DATA_MAPPING_GATE_MSG` (`stepConstants.ts`, e.g.
   `dataModel: 'Select a target data model (and team).'`). Discard-confirm dialog
   `discard-mapping-confirm-dialog` (`useDiscardMappingConfirm.tsx:29`).

### B. CDM authoring view — `common/lineage/CDM/`
Mounted in the workspace via `CanvasVisualContent.tsx:5,88` (`<CDMView/>`) when the active
project `isCDMProject`. Header banner gated by `isCDMProject` (`Sql/Header.tsx:252-254`).
`CDMView.tsx:74-94` has two tabs: **Tables** (`CDMViewTables`) and **Tests** (`CDMViewTests`).

- Tables (`TableRow.tsx`,`Tables.tsx`): each row `cdm-table-${name}` (`TableRow.tsx:442`),
  edit `cdm-table-${name}-edit-button` (`:456`), delete `cdm-table-${name}-delete-button` (`:467`),
  add-column `cdm-table-add-column-button` (`:481`), expanded mappings `expanded-mappings-table` (`:255`),
  DQ badges `dq-check-badge-${name}` (`:152,:161`). Add/update dialog `add-table-dialog`/`update-table-dialog`
  (`Tables.tsx:112`) with `*-name-input` (`:146`), `cdm-table-description-textarea` (`:160`),
  confirm `*-add-button`/`*-update-button` (`:129`). Delete confirm `delete-table-confirm-dialog` (`TableRow.tsx:397`).
- Tests/DQ (`Tests.tsx`,`TestsPropertiesPane.tsx`): per-table `cdm-tests-table-${name}` (`Tests.tsx:718`),
  per-column `cdm-tests-column-${name}` (`:798`), search `cdm-tests-search-input` (`:469`),
  check cards `dq-check-card-${name}` (`TestsPropertiesPane.tsx:331,:407`), save `dq-check-save-button` (`:365`),
  query expand dialog `dq-check-query-expanded-dialog` (`:611`).
- Onboarding table picker `cdm-table` + filter inputs `cdm-table-{name,type,description}-filter-input`
  (`harmonization/onboarding/cdmTables.tsx:48,:64,:87,:115`).

### C. Harmonize Copilot prompt builder — `Copilot/CopilotAgentChat/HarmonizePromptBuilder.tsx`
Opened from agent chat when option `harmonize` chosen (`AgentChatRenderer.tsx:398-418`,
dialog `harmonize-pipeline-dialog` titled "Harmonize Pipeline"). Fields:
`harmonize-prompt-builder-project` (CDM, required, `:76`), `-pipeline` (reference pipelines,
multi, `:84`), `-table` (target schema, required+creatable, `:92`), `-extra` (`:102`),
submit `-submit` (`:124`), cancel `-cancel` (`:117`). The generated prompt string
(`getPrompt`, `:17-34`): `Harmonize the sources in the canvas as per CDM @project:<id> [using
the reference pipelines @pipeline:<id>…] to the schema @schema:<table>. <extra>` — useful as
an observable signal that the harmonize tool was invoked with the right refs.

### CDM project creation entry
`EntityCreateDialog.tsx` (`isCDMKind = kind===Entity.CDM` `:303`) calls `useCDMAction().createCDM`
(`:270,:395-396`); name input `entity-create-dialog-name-input` (`:700`). Backend POST below.

---

## 4. Tape / attachment upload  (link out — do NOT re-derive)

Upload/attach + harmonize entry points on `demo.cloud.prophecy.io` are fully documented in the
**`prophecy-demo-upload-validation`** skill.
Summary: 6 working entry points — (1) Home "Attach Tape or Docs"→"Get Started", (2) in-project
Source/Target drawer→"Upload File", (3) canvas drag-drop, (4) agent paperclip→"Process as
Table"→"harmonise this tape", (6) attach-as-Reference. Size limits: table dropzone ≤3 GB,
agent single-file `SINGLE_FILE_MAX_SIZE=30 MB` (effective reject higher), zip decompressed
≤100 MB, backend cap `maxFileBytes=350 MB`. A clean over-cap rejection toast = PASS; a
hang/OOM/crash = P0. For any tape-size/attachment-ref-store ticket, run that skill's rubric.

---

## 5. Observable signals  (capture these for a finance/CDM verdict)

| Fix area | Observable artifact | How to capture | Source path |
|---|---|---|---|
| CDM project create | POST `/editor/sqlEditor/project/createCDM` 2xx + returned project id | DevTools Network / `read_network_requests` after EntityCreate "Create" | routes `:327`→`EditorController.createCDMProject` (`EditorController.scala:526`); eweb `SqlEditorController.scala:1441` |
| CDM list (step-3 picker) | `cdmProjects` GraphQL response array; picker renders `available-data-models-list` rows | snapshot the **step-3 tabpanel** + read its network response | `useCDMProjects.tsx`; resolver `ProjectDef.scala:1972-1976`; query `cdm/cdmProjectListQuery.ts` |
| Lineage / mapping compute | `/lineage/sql/project` (GET/POST) and `/lineage/sql/pipeline/dataset` responses | Network capture during workspace load / column lineage | routes `:353-354,:357`→`AppLineageController.sqlProjectLineage` (`:171`) / `sqlDatasetColumnLineage` (`:204`) |
| Harmonisation status/props | `harmonizationProperties{status,mappings[]}` on Project; `updateHarmonizationStatus` mutation | GraphQL response; React state | `useProjectHarmonizationProperties.tsx`; resolver `ProjectDef.scala:1191-1194,:4014-4018` |
| Mapping wizard UI state | active step, gate-error toasts, preview row/col counts | DOM snapshot of the data-mapping tab (not full-page) | `NewDataMappingTab.tsx`; `ReviewDataTab.tsx:236,:240` |
| Harmonize copilot prompt | generated prompt string + `create_harmonization_pipeline` agent call | read agent chat message / WS frames | `HarmonizePromptBuilder.tsx:17-34`; backend `AgentWebSocketClient.scala`, `kinesis/package.scala:42` `HarmonizeTool` |
| CDM authoring edits | table/test rows in `CDMView`; add/update/delete dialogs | screenshot the Tables/Tests tabpanel | `common/lineage/CDM/*` selectors in §3.B |

Capture house-style + selector priority: see `_shared.md` §3 (data-test-id first).

---

## 6. Project flags

On the `Project` GraphQL type (`common/types/index.ts:62-71`):

| Flag | Type | Meaning / use |
|---|---|---|
| `isHarmonizationProject` | bool (`:68`) | project is a harmonisation/mapping project |
| `isCDMProject` | bool (`:69`) | project is a CDM authoring project → drives CDMView + header banner (`Sql/Header.tsx:252`) |
| `isHarmonizationFinalised` | bool (`:70`) | mapping finalised |
| `harmonizationProperties` | `{status, mappings[]}` (`:57-60,:67`) | status enum `HarmonizationStatus {New, initialized, inprogress, finished}` (`:44-49`); each mapping `{fileName, schema, tableProperties}` (`:51-55`) |

Note the **runtime** redux flag `isHarmonizationProjectPanelOpen` (`Sql/Execution/types/types.tsx:404`)
is UI panel state, NOT the persisted project flag — don't confuse the two.

---

## 7. Backend  (read-only reference; repo `prophecy`)

| Concern | Path:line |
|---|---|
| Create CDM route | `modules/app/conf/routes:327` POST `/editor/sqlEditor/project/createCDM` → `EditorController.createCDMProject` |
| Create CDM controller | `modules/app/app/controllers/EditorController.scala:526` (posts to eweb `/sql/project/createCDM`) |
| Create CDM eweb handler | `modules/editor/eweb/app/controllers/SqlEditorController.scala:1441` |
| Lineage routes | `routes:353-354` GET/POST `/lineage/sql/project`; `:357` POST `/lineage/sql/pipeline/dataset` (also `:355` indexStatus, `:356` clearIndex) → `AppLineageController` (`:171`,`:204`,`:136`) |
| GraphQL: cdmProjects query | `modules/metadataV2/mweb/.../graphql/schema/ProjectDef.scala:1972-1976` (→ `project.getCDMProjects`) |
| GraphQL: harmonizationProperties field | `ProjectDef.scala:1191-1194` |
| GraphQL: updateHarmonizationStatus mutation | `ProjectDef.scala:4014-4018` (→ `project.updateHarmonizationStatus`) |
| Model layer | `mweb/.../models/entities/project.scala` `updateHarmonizationStatus` `:2716`, `getCDMProjects` `:2742`, `getHarmonizationProjects` `:2769`, `harmonizationProperties` `:5388` |
| Harmonisation business logic | `modules/common/core/.../sql/harmonize/` — `HarmonizationService.scala`, `CDMDetails.scala`, `CDMJsonConverter.scala`, `CDMRepository.scala`, `HarmonizationFileChangeValidation.scala` |
| Copilot harmonize tool | `modules/common/core/.../copilot/kinesis/package.scala:42` `HarmonizeTool="harmonize_tool"`; `.../sql/sandbox/AgentWebSocketClient.scala` (harmonize ctx/mapping/CDM URL) |
| Product/industry enum | `modules/metadataV2/mclient/.../aspects/AspectsValues.scala:225` `UserProductType.Finance`; `:1451` `IndustryType.Finance` |

> GraphQL schema names (verified via the resolver agent, not opened directly here):
> `mcrosscommon/.../schema.graphql` declares `cdmProjects`, `harmonizationProperties`,
> `updateHarmonizationStatus`. Treat the resolver `.scala` paths above as primary truth.

---

## 8. Pitfalls  (full entries in `../pitfalls.md`, 2026-05-29)

- **CDM picker "No common data models available"** — the step-3 target-model picker can show
  this empty state even when a CDM exists in the sidebar; the picker reads the `cdmProjects`
  API, the sidebar reads the project file tree (different data sources). Verify the picker's
  own network response, not the sidebar. (`SelectTargetDataModelTab.tsx:124-127`)
- **DOM text check is not sufficient** — a full-page `innerText` substring (e.g. `rmbs_loan`)
  can match the sidebar while the step-3 picker is empty. Always snapshot/screenshot the
  **exact step-3 tabpanel** component, never the whole page.
- **Read ALL run-dir screenshots before verdict** — a `NN-FAIL-*.png` from a parallel agent
  is a red flag that contradicting evidence exists.

See `../pitfalls.md` for the verbatim Symptom/Cause/Fix of each, plus the cross-cutting traps
(Asana project-vs-task URL, `beforeunload` "Leave site?" dialog between tickets) in `_shared.md`.
