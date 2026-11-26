---
name: ROUTER
description: Lookup tables that map a ticket (URL base path, keywords, provider) to the ≤3 context slices to load (_shared + edition + engine). Not for product facts, selectors or verdict rules — those are in the slices themselves.
last_verified: prophecy-frontend@30613fb16f 2026-11-26
---
# Edition/Engine Router  (verify-fix context layer)

Detection rules for picking which context slices to load for a ticket. **Lookup tables, not
prose.** Pinned to product `releases/v4.2.9`. Load **≤3 slices per ticket** (cost guard).

## Composition rule

For each ticket load exactly:

```
_shared.md  +  editions/<edition>.md  +  editions/engine-<engine>.md
```

Never load more than these 3. `_shared.md` is ALWAYS loaded. Pick `<edition>` and `<engine>`
from the tables below.

## Resolution order (stop at first confident hit)

1. **PR-touched dir** (richest) — Backend-only PR row first, then the Engine + Edition dir tables.
2. **Ticket env URL path** — base-path + engine-segment tables.
3. **Vertical-hint keywords** in ticket text — raise Structured-Finance confidence.
4. **Live-app observation** (Spec #2 only) — read base path / project type in the browser
   before verifying. If still ambiguous after 1–3, load `_shared` + `standard-others` +
   best-guess engine, and have Spec #2 confirm at runtime.

## Backend-only PR (checked first)

| Signal | Edition | Engine | Ground truth |
|---|---|---|---|
| PR touches only prophecy-orchestrate / orchestrator connectors → edition `standard`, engine `sql` (orchestrated SQL pipelines; Prophecy In Memory) | `standard-others.md` | `engine-sql.md` | orb-knowledge:product/automate/README.md:24 (Prophecy Automate = the runtime that executes SQL-edition projects); orb-knowledge:product/automate/connectors/README.md:25 (every SQL-edition fabric on Prophecy Automate uses these connectors); Prophecy In Memory runs on that orchestrator (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md:36, `../providers.md` prophecy_in_memory) |

"Only" = every file of every PR is in `prophecy-orchestrate`. Edition `standard`: a backend PR carries no URL base path
(Edition table: none → Standard). The provider still comes from `checks/provider.mjs`, not from this row. Any
frontend/monorepo file in the PR → the tables below instead.

## Edition table

| Signal (URL substring) | Edition | File | Ground truth |
|---|---|---|---|
| `/finance/` | Structured Finance | `structured-finance.md` | `prophecy-frontend/frontend/core/src/common/urlBasePath.ts:6` `FINANCE_BASE='/finance'` |
| `/professional/` | Professional | `professional.md` | `urlBasePath.ts:7` `PROFESSIONAL_BASE='/professional'` |
| `/metadata/` or none | Standard / others | `standard-others.md` | `urlBasePath.ts:5` `METADATA_BASE='/metadata'` |

Detection logic mirrors `getBasePathFromUrl()` (`urlBasePath.ts:9`): finance wins over
professional wins over metadata. Backend mirror: `UserProductType {Finance, Professional}`
(`prophecy/modules/metadataV2/mclient/src/main/scala/io/prophecy/metadata/client/aspects/AspectsValues.scala:221-235`).

## Engine table

| Signal | Engine | File | Ground truth |
|---|---|---|---|
| URL `/sql/<uid>` | SQL | `engine-sql.md` | route tree `pages/Sql/` |
| URL `/ide/pipeline/`, `/ide/dataset/` | Spark | `engine-spark.md` | `pages/Workflow/` |
| PR dir `prophecy-frontend/.../pages/Sql/` | SQL | `engine-sql.md` | PR diff |
| PR dir `prophecy-frontend/.../pages/Workflow/` | Spark | `engine-spark.md` | PR diff |
| qa `pageObjects/fabrics/sql/`, `pipelineEditor/sql/` | SQL | `engine-sql.md` | qa_automation |
| qa `pageObjects/fabrics/spark/`, `pipelineEditor/spark/` | Spark | `engine-spark.md` | qa_automation |
| backend `CodeLanguage = sql` | SQL | `engine-sql.md` | `AspectsValues.scala` (CodeLanguage) |
| backend `CodeLanguage = scala\|python` | Spark | `engine-spark.md` | `AspectsValues.scala` |

Enum: `FabricProviderType {Spark, SQL, Airflow, DataQuality, Orchestration}`
(`prophecy-frontend/frontend/core/src/common/Fabric/types.ts:7`).
Default when no engine signal: **Spark** (the default pipeline editor), but flag low confidence.

## Vertical-hint keywords (raise Structured-Finance confidence even on a generic URL)

`harmoniz` · `CDM` · `common data model` · `tape` · `loan tape` · `RMBS` · `mapping` ·
`finance` · `schema mapping`. If present and URL is `/metadata` or unknown → treat as
Structured Finance candidate and confirm at runtime (Spec #2).

## Runtime confirmation hooks (for Spec #2)

- `getProductTypeFromBasePath()` → `Product.Finance | Professional` (`urlBasePath.ts:51`)
- `isVerticalAppRoute()` (`urlBasePath.ts:20`)
- Project flags: `isHarmonizationProject`, `isCDMProject` (frontend project metadata)

## Provider (binding)

Provider is separate from edition/engine: the ticket's data provider is binding, no fallback. Detection `checks/provider.mjs`; per-provider facts in [`../providers.md`](../providers.md). Not counted in the 3-slice cap; load only the one provider section needed.
