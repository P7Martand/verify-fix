---
name: standard-others
description: Standard edition slice (/metadata, or no edition signal): only what is distinct to the standard shell. Not for engine surfaces (engine-spark.md / engine-sql.md) or vertical apps.
last_verified: prophecy-frontend@30613fb16f 2026-06-26
---
# Standard / "others" edition  (`/metadata`)  — verify-fix

Loaded when the ticket URL base is `/metadata` (or no edition signal). Ground truth
`prophecy-frontend/frontend/core/src/common/urlBasePath.ts:5` (`METADATA_BASE='/metadata'`).
Pinned to `releases/v4.2.9`.

## What this covers

The default (non-vertical) Prophecy experience: the data-engineering product without the
Professional or Structured-Finance vertical-app shells. `isVerticalAppRoute()` returns **false**
here (`urlBasePath.ts:20`). Most functional surface (projects, pipelines, jobs, fabrics,
lineage, gems, SQL IDE) is **engine-specific** — so for a `/metadata` ticket the real working
context is `engine-spark.md` or `engine-sql.md`. This file only captures what is *distinct* to
the standard shell.

## Distinct surfaces & nav

| Surface | URL | Page object |
|---|---|---|
| Metadata home | `/metadata` | `pageObjects/home.ts` |
| User metadata | `/metadata/entity/user` | `pageObjects/home.ts` (`navigateToMetadataPage`) |
| Entity (project/pipeline) | `/metadata/entity/projects/<id>` | `pageObjects/projects/`, `projectBrowser/` |

URL assembly mirror in qa: `TestGenericConstants.getMetadataUrl` →
`${baseUrl}/metadata`, `getMetadataUserUrl` → `${baseUrl}/metadata/entity/user`
(`e2e-tests/testFrameworks/e2e-tests/config.ts`, `pageObjects/allMightyParentPage.ts:navigateToMetadataPage`).

## Edition gating to expect on standard env

- Fabric creation may be disabled with: **"Fabric Creation is disabled. Please upgrade to
  Enterprise edition."** (`pageObjects/create/create.ts:43`).
- Transpiler import disabled in non-Enterprise (`pageObjects/transpiler/transpilerHome.ts:294`).
- A standard ticket exercising a pro/finance-only feature is likely mis-routed — re-check the
  ticket URL base path and the vertical-hint keywords in `ROUTER.md`.

## Where the real work is

→ For the actual bugged surface, compose with **`engine-spark.md`** (pipeline IDE, gems,
clusters) or **`engine-sql.md`** (SQL IDE, models, dbt). This file is intentionally thin.
