---
name: _shared
description: Always-loaded cross-edition context: URL → edition/engine cheat-sheet, login/nav deltas, selector house-style, observable-signal taxonomy for evidence, scenario-reuse map. Not for edition- or engine-specific surfaces (load the edition and engine slices).
last_verified: prophecy-frontend@30613fb16f 2026-06-26
---
# Shared context  (ALWAYS loaded)  — verify-fix

Cross-cutting context loaded for every ticket regardless of edition/engine. Pinned to
`releases/v4.2.9`. See `ROUTER.md` for which edition/engine slices to load alongside this.
Builds on the older `../product-orientation.md`, `../login.md`, `../navigation.md`,
`../pitfalls.md` — read those too; this file is the edition-aware superset of detection +
observable signals.

---

## 1. URL → edition / engine cheat-sheet

```
https://<host>.prophecy.io / <base> / ...
                              ^^^^^^
  base = /metadata    → Standard / others   (standard-others.md)
       = /professional → Professional        (professional.md)
       = /finance      → Structured Finance  (structured-finance.md)

engine segment:
  /sql/<uid>                 → SQL    (engine-sql.md)
  /ide/pipeline/, /ide/dataset/ → Spark (engine-spark.md)
```

Ground truth: `prophecy-frontend/frontend/core/src/common/urlBasePath.ts`
(`getBasePathFromUrl`, `METADATA_BASE`/`FINANCE_BASE`/`PROFESSIONAL_BASE`).
Strip the host to find `<base>`; finance > professional > metadata precedence.

> Demo/staging hosts seen in tickets: `demo.cloud.prophecy.io`, `staging.cloud.prophecy.io`.
> The e2e default test env uses `/metadata` (Standard) gated by a backend flag
> (`is_professional_edition_enabled`, qa `testFrameworks/e2e-tests/config.ts`), so on the
> default test env the URL may be `/metadata` even for a pro feature — prefer the **ticket's**
> URL base path, and confirm at runtime when it disagrees.

## 2. Login / nav deltas

Login is identical across editions (the app redirects unauth → base URL login). Ground truth
`e2e-tests/pageObjects/loginSignup/login.ts`; selectors documented in `../login.md`. The
**post-login landing differs by base path** — after auth, navigate to the ticket's base path
(`/metadata` | `/professional` | `/finance`) before locating the bugged surface; do not assume
`/metadata`. Beware the `beforeunload` "Leave site?" dialog between tickets (see `../pitfalls.md`).

**Login success proof is edition-specific** (the cred fail-fast gate depends on it): the
post-auth anchor is `side-nav-logout-button` on Standard but `vertical-nav-user-profile-button`
on the vertical shells. **`prophecyLogo` is NOT proof — it renders on the Signin page too.** Use
the table + failure signals in `../login.md` § "Login success proof".

## 3. Selector house-style (qa_automation conventions)

Use in this priority order (matches the repo):

1. **`data-test-id`** (most stable) — `//*[@data-test-id='clone-project-dropdown-item']`,
   helper `DataTestIDElements.getDataTestIdLocator(page,'id')`.
2. **Text-anchored + relative traversal** —
   `//label[normalize-space()='Worker type']/following-sibling::div[1]//input`,
   helper `ButtonElements.buttonNormalizedSpace.replace('{name}', …)`.
3. **Placeholder / aria-label** — `//textarea[contains(@placeholder,'…')]`,
   `//button[@aria-label='Execute Job']`.
4. **Role + value** (radios) — `//button[@role='radio' and @value='u2m']`.
5. **Row-action by name** —
   `//td[normalize-space()='{name}']/following-sibling::td//*[contains(@data-icon-name,'Trash')]`.

When reading a PR diff, harvest `data-test-id` / `data-test` attrs and component names →
these become the live selectors. Prefer them over text.

## 4. Observable-signal taxonomy  ★ (the Spec #2 evidence-ledger contract)

A verdict (PASS/FAIL) must cite a **concrete observed artifact tied to the PR change** from this
table. No matching artifact observed → **INCONCLUSIVE**, never a verdict on inference.

| Fix class | Observable artifact | How to capture | Source of truth |
|---|---|---|---|
| Backend API behavior | network response on a specific route (status/payload) | Playwright network capture on the route path | `prophecy/modules/app/conf/routes` |
| Error handling | response body `{code, message, errorType}`; specific `ErrorCode` value | network body / toast text | `prophecy/modules/common/com/src/main/scala/io/prophecy/api/ErrorCode.scala` |
| Pipeline/job run | `RunStatus {RUNNING,ERROR,WARNING,SUCCEEDED}`; run logs | orchestrate `GET /history/pipeline/{id}` + `/logs` | `prophecy-orchestrate/pkg/models` |
| Codegen | generated code (`/codegen/getCode`), validation (`/codegen/validate/graph`) | network response | `conf/routes:266` |
| Pure UI / render | exact DOM element / `data-test-id` / text the diff introduced | snapshot/screenshot of the **specific component** (never full-page text — see pitfalls 2026-05-29) | PR diff + frontend |
| Edition gating | gate message (e.g. "upgrade to Enterprise edition"); pro endpoints | DOM text + network | qa `pageObjects/create/create.ts:43`; routes `/professional/*` |
| Harmonization / CDM | project flags; `createCDM` / `lineage/sql` responses; mapping UI state | network + component snapshot | `conf/routes:327` `/editor/sqlEditor/project/createCDM`, `:353-357` `/lineage/sql/*` |

> **Anti-hallucination rule (carried from `../pitfalls.md`):** a `document.body.innerText`
> substring is NOT evidence — the bugged component and an unrelated sidebar can both contain the
> string. Capture the **specific component** under test. Always read every screenshot already in
> the run dir before finalizing; a `*FAIL*`-named frame is a strong prior the bug still repros.

## 5. Scenario-reuse map  (e2e-tests/endUserScenarios/)

| Area | Scenario class | Engine |
|---|---|---|
| signup/login | `signupLogin/` (`SignupScenarios.loginIfNotLoggedInQuick`) | both |
| projects | `projects/projectsScenarios.ts` | both |
| pipeline (Spark) | `pipeline/pipelineScenarios.ts` | Spark |
| SQL models/pipelines | `sql/pipelinesSQLScenarios.ts`, `sql/sqlScenarios.ts` | SQL |
| fabrics (Spark) | `fabrics/databricksFabricsScenarios.ts` (+ emr/dataproc) | Spark |
| fabrics (SQL) | `fabrics/sqlFabricsScenarios.ts` | SQL |
| jobs | `jobs/jobsScenarios.ts` | both |
| lineage | `lineage/lineageScenarios.ts` | both |
| gems | `gems/gemsScenarios.ts` | both |
| teams | `teams/teamsScenarios.ts` | both |
| transpiler | `transpiler/transpilerScenarios.ts` | both |

Reading these (and page objects) for **selectors/flows** during verification is fine. Full
helper-reuse mandate applies only to E2E script authoring (SKILL Phase 6).

## 6. Backend product/engine model (quick reference)

- Edition: `UserProductType {Finance, Professional}` — `AspectsValues.scala:221-235`; stored
  `TeamAdminInfoAspectValue.productType` (`:691`). Legacy → Professional if
  `PROPHECY_PROFESSIONAL_EDITION_ENABLED`.
- Engine via language: `CodeLanguage {scala, python, r, sql}` — scala/python → Spark codegen,
  sql → SQL codegen (`AspectsValues.scala`).
- Fabric: `FabricProviderType {Spark, SQL, Airflow, DataQuality, Orchestration}`
  (`prophecy-frontend/frontend/core/src/common/Fabric/types.ts:7`).
