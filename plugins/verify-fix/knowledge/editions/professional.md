---
name: professional
description: Professional edition slice (/professional): detection, route map, vertical-app shell gating, Pro-only surfaces and signals. Not for /metadata or /finance tickets, nor engine detail (load engine-sql.md).
last_verified: prophecy-frontend@30613fb16f 2026-06-26
---
# Professional edition  (`/professional`)  — verify-fix

Loaded when a ticket's URL base path is `/professional`. The Professional **vertical-app shell**:
a simplified, credit-metered, self-serve SQL product (Home / Projects / Monitoring / Settings)
distinct from the full `/metadata` data-engineering experience. Pinned to `releases/v4.2.9`,
dated 2026-06-22. Compose with `_shared.md` (always) + the engine slice — Professional is
SQL-only in practice (`engine-sql.md`); see `ROUTER.md` for the load rule (≤3 slices).

---

## 1. Detection — "is this Professional?"

| Signal | Where | Value |
|---|---|---|
| URL base substring `/professional/` | `prophecy-frontend/frontend/core/src/common/urlBasePath.ts:7` | `PROFESSIONAL_BASE='/professional'` |
| `getBasePathFromUrl()` precedence | `urlBasePath.ts:9-18` | finance > professional > metadata |
| `isVerticalAppRoute()` → true | `urlBasePath.ts:20-23` | true for FINANCE_BASE \| PROFESSIONAL_BASE |
| `getProductTypeFromBasePath()` → `Product.Professional` | `urlBasePath.ts:51-56` | maps base → enum |
| Frontend product type (runtime) | `frontend/core/src/common/VerticalApps/utils.tsx:10-50` | `useProductType()` returns `Product.Professional`; `useIsProfessionalVerticalApp()` (`:47-50`) |
| Backend edition enum | `prophecy/modules/metadataV2/mclient/src/main/scala/io/prophecy/metadata/client/aspects/AspectsValues.scala:220-235` | `UserProductType.Professional`; `isProfessional(productType, legacyFlag)` |
| Stored team productType | `AspectsValues.scala:689-695` | `TeamAdminInfoAspectValue.productType: Option[UserProductType]` |
| qa env flag (default test env) | qa `e2e-tests/testFrameworks/e2e-tests/config.ts:367` | `isProfessionalEnv = …is_professional_edition_enabled` |
| qa run flag (grep tag) | `config.ts:309-311` | `isProfessionalEditionRun` ← grep tag `professional_edition` |

> **Default-vertical gotcha** (`utils.tsx:23-24`): if `isVerticalAppsEnabled` is on **and the team
> has no productType set**, `useProductType()` defaults to **Professional**. Backend mirrors this:
> `isProfessional()` is true when `productType` unset + legacy `PROPHECY_PROFESSIONAL_EDITION_ENABLED`
> flag (`AspectsValues.scala:230-235`). So a team can be "Professional" with no explicit DB value.
> Prefer the **ticket's URL base** over env assumptions (`_shared.md §1`).

## 2. Route map  (`/professional/*`)

Route strings are relative; the router mounts them under `basename=PROFESSIONAL_BASE`. Source:
`prophecy-frontend/frontend/core/src/common/url.ts` (`vAppRouteMap` :200-208, `VAPP_Private_Routes` :588-598).

| Page | URL (full) | Renders | Source |
|---|---|---|---|
| Home | `/professional/` | vertical-app home | `url.ts:201` `vAppRouteMap.Home='/'` |
| Project listing | `/professional/projects` | project list | `url.ts:203` `Project.Listing` |
| Create project | `/professional/projects/create` | create-project | `url.ts:204` `Project.Create` (imported variant: `ProjectSourceType.imported`, `url.ts:591-593`) |
| Project detail / SQL workspace | `/professional/project/:uid` | SQL IDE workspace | `url.ts:205` `Project.Detail` (`SqlIdeWorkspaceQueryParams`) |
| Monitoring | `/professional/monitoring` | observation home | `url.ts:207` `vAppRouteMap.Monitoring` |
| Settings (tabbed) | `/professional/settings/:tab` | `VerticalAppUserSettings` | `pages/UserSettings/VerticalAppUserSettings.tsx:38-64` |

Router branch: `isVerticalApp` → vertical-app route set vs the enterprise/metadata route set
(`frontend/core/src/router/PrivateRoutes.tsx`, `getVerticalAppRoutes()`). Settings tab groups:
`VERTICAL_SETTINGS_LAYOUT` (`VerticalAppUserSettings.tsx:38-58`) — **Billing** tab entity
`'billing'` (`:50`) is shown **only** when professional (hidden via `:114-118`
`entity==='billing' && !isProfessionalVerticalApp`).

## 3. Vertical-app shell — what it gates

| Concern | Hook / config | Source |
|---|---|---|
| productType + basePath | `useProductConfig()` → `{productType: Product.Professional, basePath: PROFESSIONAL_BASE}` | `common/VerticalApps/useProductConfig.ts:16-20` |
| is-vertical / is-pro | `useProductType`, `useIsVerticalApp`, `useIsProfessionalVerticalApp` | `common/VerticalApps/utils.tsx:10,30-33,47-50` |
| Sidebar (Professional set) | `VerticalAppSideNavbar` — Home / Monitoring / Projects / Hub only | `layout/VerticalAppSideNavbar.tsx` (test-ids `:382,389,396,447`) |
| Upload affordance copy | `FileUploadText[Professional]='Attach Data'`; prompt placeholder | `common/VerticalApps/constants.ts` (Professional keys) |

Sidebar `data-test-id`s (live selectors): `vertical-nav-home-button`,
`vertical-nav-monitoring-button`, `vertical-nav-projects-button`, `vertical-nav-package-hub-button`.

## 4. Pro-only surfaces & observable signals

Credit/metering is the headline Professional-only system. Frontend lives under
`frontend/core/src/common/credits/ProfessionalEdition/` + `pages/UserSettings/UsageAndBilling/ProfessionalEdition/`.

| Surface | URL / trigger | Observable artifact | Source path |
|---|---|---|---|
| Metering fetch | (any pro route) | `GET /api/professional/metering/{teamId}` → `ProfessionalMeteringInfo` | client `credits/ProfessionalEdition/data/api.ts:23-25`; backend `ClusterController.getProfessionalMeteringInfo` (`ClusterController.scala:2220`), route `conf/routes:134` |
| Plans | settings/billing | `GET /api/professional/plans` | route `conf/routes:135`; `ClusterController.scala:2265` |
| Free trial | (cluster) | `GET /api/professional/freeTrial` | route `conf/routes:137`; `ClusterController.scala:2300` |
| Update usage limit | "Manage monthly spending" save | `POST /api/professional/usageLimit/{teamID}` (body `{alertAmount,budgetAmount,seats}`) | route `conf/routes:136`; `ClusterController.scala:2337` |
| Credit-status gating | feature execute when blocked | `useProfessionalCreditStatus()` flags `isOutOfCredits`/`isLowOnCredits`/`isAtAlertLimit`/`isAtBudgetLimit`/`isBlocked` | `credits/ProfessionalEdition/hooks.tsx:67-74` |
| Blocked-reason dialog | out-of-credits / over-budget | text "…has used all available credits on the Starter plan." / "…has reached the monthly budget limit."; CTAs `data-test-id='upgrade-to-pro-edition-button'` / `'increase-budget-limit-button'` | `credits/ProfessionalEdition/BlockedReason.tsx:34,41,59,66` |
| Credits-limit banner | blocked team | "Upgrade Now" / "Increase Budget"; `data-test-id='readonly-banner-button'` | `credits/ProfessionalEdition/CreditsLimitBanner.tsx:21,23,39,41` |
| Billing tab (Credit Usage) | `/professional/settings/billing` | "Monthly Credits"; per-resource rows AI Requests / Compute / Data Egressed / Data Storage / Team Members | qa `usageAndBilling.ts:66-70,165,178` + frontend `UsageAndBilling/ProfessionalEdition/components/` |

`blockedReasonShort` strings (toast/inline, `hooks.tsx:97-107`): "Please upgrade your plan to use
this feature." / "Please increase your budget to use this feature." Plan thresholds: Starter
out-of-credits at usage ≥100%, low at ≥90% (`hooks.tsx:67-70`).

## 5. Entitlement / gating notes

- **Credit gating is the pro entitlement gate.** Execution is blocked (`isBlocked`) when a Starter
  team hits 100% usage or crosses its budget limit (`hooks.tsx:67-74`); a `BlockedReason` modal /
  banner appears with upgrade/increase-budget CTAs. PASS evidence for a gating fix = the specific
  banner/dialog DOM (test-ids above) **or** the `/professional/metering` network payload — not a
  full-page text grep (`_shared.md §4` anti-hallucination rule).
- **Usage limits** are set via `POST /professional/usageLimit/{teamID}` (alert + budget amounts);
  observable as the toast + the re-fetched metering payload. Backend proxies Athena
  (`ATHENA_URL`), returns `Ok` even on upstream failure with `{success:false,...}`
  (`ClusterController.scala:2245-2262`) — so check the JSON `success` field, not just HTTP 200.
- **Billing tab** only renders for professional (`VerticalAppUserSettings.tsx:114-118`).
- **Cross-edition gates seen on the *standard* env** (a pro feature mis-routed to `/metadata`
  surfaces these): "Fabric Creation is disabled. Please upgrade to Enterprise edition."
  (qa `pageObjects/create/create.ts:43`); "Import is disabled. Please upgrade to Enterprise
  edition." (qa `pageObjects/transpiler/transpilerHome.ts:291-294`). If you see these on a
  `/professional` ticket, re-check the URL base — likely mis-routed (`standard-others.md`).

## 6. Page objects / scenarios (qa_automation)

| Flow | Page object / method | Source |
|---|---|---|
| Usage & billing verify | `UsageAndBilling` — `verifyStarterPlan` / `verifyProPlan` / `verifyEnterprisePlan` / `verifyUpgradeToPro` / `verifyProPlanBillingOverview` | `e2e-tests/pageObjects/usageAndBilling/usageAndBilling.ts:139-214` |
| Credit-row assertions | `parentAiRequests`/`parentCompute`/`parentDataEgressed`/`parentDataStorage`/`parentTeamMembers` (td-by-text) | `usageAndBilling.ts:66-70,228-250` |
| "Upgrade now" button | `upgradeNowButton` (normalized-space) | `usageAndBilling.ts:49` |
| Stripe checkout | `Payments` — `subscribeButton` (`hosted-payment-submit-button`) | `pageObjects/thirdParty/payment/payments.ts:13,38` |
| Create pro team | `createTeamProfessional(name, desc)` | `pageObjects/metadata/team/team.ts:218` |
| Env / run flags | `isProfessionalEnv`, `isProfessionalEditionRun` | `testFrameworks/e2e-tests/config.ts:86,154,309,367` |
| Run tag | grep `professional_edition` | `config.ts:310` |

Reuse these selectors/flows for verification (script-authoring reuse mandate = SKILL Phase 6 only,
per `_shared.md §5`).

## 7. Pitfalls / notes

- **No edition signal ≠ Standard.** With `isVerticalAppsEnabled` + unset team productType, the app
  defaults to Professional (`utils.tsx:23-24`; backend `AspectsValues.scala:230-235`). Trust the
  ticket URL base; confirm `getProductTypeFromBasePath()` at runtime when ambiguous.
- **Backend returns 200 on Athena failure.** Metering/plans/usageLimit endpoints wrap upstream
  errors as `Ok(Json.obj("success"->false,...))` (`ClusterController.scala:2245-2262, 2289-2296`).
  A `200` is not proof of success — assert the body's `success`/payload shape.
- **Professional ⇒ SQL engine** in practice (`/professional/project/:uid` → SQL workspace,
  `url.ts:205`). Pair with `engine-sql.md`, not `engine-spark.md`.
- **Capture the specific component**, never `document.body.innerText` — the same string ("Upgrade
  Now", "Monthly Credits") appears in banner, dialog, and billing tab (`_shared.md §4`).
- Cross-links: `_shared.md` (detection + signal taxonomy), `ROUTER.md` (slice-load rule),
  `standard-others.md` (the `/metadata` counterpart for mis-routed pro tickets).
