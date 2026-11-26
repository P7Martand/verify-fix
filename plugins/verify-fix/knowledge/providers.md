---
name: providers
description: Per-provider fabric facts for verify-fix (Databricks, Snowflake, BigQuery, Prophecy In Memory). The ticket's provider is binding; load when creating or checking a fabric.
last_verified: orb-knowledge@f29468f638a2 2026-11-26
---

# Providers (binding)

Run on the ticket's provider. Never fall back to another. Detection: `checks/provider.mjs`. Different provider used = verdict qualifier `different provider: <used>`.
Providers: `databricks | snowflake | bigquery | prophecy_in_memory`. Claims cite `orb-knowledge:<path>`; `UNVERIFIED` = not in orb-knowledge, blocks its case until confirmed live.

Headless harness: three providers (databricks, snowflake, bigquery). Prophecy In Memory runs on the Chrome path.

## Common to all
- Fabric = team-owned execution environment: credentials + endpoints. Create via Create Entity -> Fabric. (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)
- Unified form: `POST/PUT /api/unified/fabric`; flag `prophecy.ui.unified.fabric.enabled`, server default true. Writes metagraph, orchestrator, execution in one call, rollback on failure. (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)
- Legacy (non-unified) fabrics still exist and open in legacy edit mode; job scheduling ignores legacy SQL fabrics. (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)
- Credentials encrypted per field in metagraph; orchestrator-only settings, connections, secrets never in metagraph aspects. (orb-knowledge:product/shared/fabrics/fabrics-backend/README.md)
- Per-field form inputs, required-field lists, validation messages: UNVERIFIED (orb-knowledge has labels and flow, not field lists). Read the live form; take a screenshot as evidence.
- Test-connection for some providers runs on the execution service URL, not `/api`. (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)

## databricks
- Labels: `Databricks (SQL)` (SQL engine), `Databricks (Spark)` (Spark engine), `Databricks` (orchestration). (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)
- Form fields: workspace URL, auth, cluster/warehouse, job sizes, cluster policies, KG indexer tab. Exact fields UNVERIFIED. Job sizes and cluster policies exist on the form. (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)
- Create: Create Entity -> Fabric -> provider Databricks; OAuth sign-in popup (`POST /oauth/login`, poll `/oauth/loginPoll`) then save. (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)
- Known limits: OAuth re-auth banners appear when tokens lapse; Spark secrets live in Databricks secret scopes (`/fabrics/:id/secrets`). Trial fabrics use a stale-SP cleanup scheduler. (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md, orb-knowledge:product/shared/fabrics/legacy-exec-fabrics/README.md)
- Unity Catalog browsing via exec `/fabric/listCatalog...`; large catalogs hit pagination/timeouts. (orb-knowledge:product/shared/fabrics/legacy-exec-fabrics/README.md)

## snowflake
- Label: `Snowflake` (SQL and orchestration). (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)
- Form fields: account, warehouse, role, auth (password or OAuth). Exact fields UNVERIFIED.
- Create: Create Entity -> Fabric -> Snowflake; OAuth sign-in uses the same popup flow as Databricks. (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)
- Known limits: half-unified Snowflake fabrics (flagged unified, no orchestration aspect) are forced back to legacy edit mode. Password rotation: `PUT /fabrics/:fabricId/credentials` rotates a unified Snowflake fabric's password via PAT; GraphQL `rotateSqlFabricUserCreds` rotates every matching team member's saved creds. Password-auth warning banner: `SnowflakePwdAuthBanner`. (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md, orb-knowledge:product/shared/fabrics/orchestrator-bridge/README.md, orb-knowledge:product/shared/fabrics/fabrics-backend/README.md)

## bigquery
- Label: `BigQuery` (SQL and orchestration). (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)
- Form fields: project, credentials, location. Exact fields UNVERIFIED.
- Create: Create Entity -> Fabric -> BigQuery; steps beyond provider selection UNVERIFIED.
- Known limits: none documented in orb-knowledge. UNVERIFIED.

## prophecy_in_memory
- Label: `Prophecy In Memory` (orchestration providers list; engine is DuckDB per connector topic `orch.connectors.duckdb-ducklake`). (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md, orb-knowledge:product/shared/fabrics/legacy-exec-fabrics/README.md)
- Form fields: `orchestrationProperties.computeSize` is the known provider-specific field; others UNVERIFIED. (orb-knowledge:product/shared/fabrics/legacy-exec-fabrics/README.md)
- Create: Create Entity -> Fabric -> Prophecy In Memory; routed through the unified path, not exec CRUD. (orb-knowledge:product/shared/fabrics/legacy-exec-fabrics/README.md)
- Known limits: none documented; not in the headless harness, run via Chrome. UNVERIFIED beyond that.
- Not the same as `Prophecy Managed (Spark)`, a Spark provider. (orb-knowledge:product/shared/fabrics/fabrics-ui/README.md)
