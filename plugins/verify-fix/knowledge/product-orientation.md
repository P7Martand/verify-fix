---
name: product-orientation
description: Short product map: top-level UI areas and the e2e page objects that model them, tech stack, environments. The one KB file the orchestrator reads; not for selectors or feature behaviour (orb product/ topics, slices, source).
last_verified: prophecy-frontend@30613fb16f 2026-05-26
---
# Product orientation: Prophecy

Prophecy is a low-code data engineering platform. The qa_automation repo tests it
end-to-end with Playwright + TypeScript.

## Top-level UI areas (and the page objects that model them)

Ground truth: `e2e-tests/pageObjects/` (36+ classes). Always check this index before
inventing selectors.

| UI area               | Page object dir / file                           |
| --------------------- | ------------------------------------------------ |
| Login / signup        | `pageObjects/loginSignup/login.ts`               |
| Home / dashboard      | `pageObjects/home.ts` (large, ~132KB)            |
| Landing / onboarding  | `pageObjects/landing/`, `pageObjects/onboarding/`|
| Projects              | `pageObjects/projects/`, `pageObjects/projectBrowser/`, `pageObjects/projectEditorLineage/` |
| Pipeline editor       | `pageObjects/pipelineEditor/`                    |
| Lineage               | `pageObjects/lineage/`                           |
| Jobs                  | `pageObjects/job/`                               |
| Gems / Gem builder    | `pageObjects/gems/`, `pageObjects/gemBuilderOld/`|
| Metadata              | `pageObjects/metadata/`                          |
| Fabrics               | `pageObjects/fabrics/`                           |
| Git integration       | `pageObjects/git/`                               |
| Copilot / AI          | `pageObjects/copilot/`, `pageObjects/aiTour/`    |
| Observation           | `pageObjects/observation/`                       |
| Execution / cluster   | `pageObjects/cluster/`, `pageObjects/executionMetrics/` |
| Search                | `pageObjects/search/`                            |
| Settings              | `pageObjects/settings/`                          |
| Package hub           | `pageObjects/packageHub/`                        |
| Document              | `pageObjects/document/`                          |
| Transpiler            | `pageObjects/transpiler/`                        |
| Usage / billing       | `pageObjects/usageAndBilling/`                   |
| Diagnostic drawer     | `pageObjects/diagnosticDrawer/`                  |
| Analysis              | `pageObjects/analysis/`                          |
| Interims              | `pageObjects/interims/`                          |
| Replay                | `pageObjects/replay/`                            |
| Third-party           | `pageObjects/thirdParty/`                        |

The base parent class is `pageObjects/allMightyParentPage.ts`. New page objects extend it
via `pageObjects/index.ts` (`indexFile.AllMightyParentPage`).

## Tech the product is built on (relevant for browser automation)

- Frontend: React (separate repo `SimpleDataLabsInc/prophecy-frontend`, cloned to
  `.frontend-cache/prophecy-frontend/` on first run)
- Test selectors: XPath-heavy in this repo; many elements addressed by visible text. When
  reading a PR diff, look for `data-testid` / `data-test` attributes and component names.

## Environments

Configured via `environment` env var and `e2e-tests/testFrameworks/e2e-tests/config.yml`.
Typical values: `qa-master`, `staging`. Local dev: `USE_LOCAL_HOST=true` →
`https://localhost:3000`.
