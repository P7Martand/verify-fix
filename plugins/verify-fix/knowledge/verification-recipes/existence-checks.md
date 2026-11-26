---
name: existence-checks
description: Cited GraphQL/REST calls and UI reads the preflight makes from the signed-in Chrome tab to check login, team, fabric (and its pick rule), connection (UI), project, pipeline, deployed version and browser. Not for verifying a fix or for mutating anything.
last_verified: prophecy-frontend@440222287598 2026-11-26
---
# Preflight existence checks

Calls the preflight skill makes from the user's signed-in Chrome tab on the target env. Read-only.
Every call is copied from the frontend source and cited `path:line` (paths relative to
`.frontend-cache/prophecy-frontend`). Nothing here is invented; a call not found in source is
`UNVERIFIED` and its row is `unchecked` (gate: ask locally, proceed-with-reason on Jenkins).

**Version rule.** The cited checkout is `4.2.11.0-699` (SHA above, dated 2026-09-17) and may differ
from the ticket's version. At run time, after `ensure-repos.sh --version <ticket version>`, re-read
every cited file at the new checkout and use the query text found there. If a cited document or
field no longer exists, mark that row `UNVERIFIED`; never fall back to the text below.

## Transport (all calls)

Run with `javascript_tool` in a tab already on the env origin. Never sign in, never read cookies.
The app sends the same three headers on every REST and GraphQL call; without them the server answers
HTTP 400 (verified live 2026-11-26, staging). Sources: `frontend/core/src/data/rest/fetchUrl.ts:33-39`
(`accept`, `Content-Type`, csrf header; `credentials: 'include'` at `:53`) and
`frontend/core/src/utils/csrf.ts:4-13` (key `csrf-token`, value `window['__prophecy-csrf-token']`).

```js
// One shared H for REST and GraphQL. POST ${origin}/api/md/graphql (frontend/core/src/utils/getServerUrl.ts:155-157)
const H = { accept: 'application/json;', 'Content-Type': 'application/json;charset=utf-8',
  'csrf-token': window['__prophecy-csrf-token'] };
const rest = (path) => fetch(path, { credentials: 'include', headers: H }).then(r => r.json());
const gql = (query, variables) => fetch('/api/md/graphql', { method: 'POST', credentials: 'include',
  headers: H, body: JSON.stringify({ query, variables }) }).then(r => r.json());
```

Security rule: The CSRF value is read inside the page and sent only to the same origin. Never return it from the JavaScript call, never write it to a file, never print it.

Return values from `javascript_tool` must be small: return only the fields needed (ids, names,
provider) as one JSON string, and filter lists in-page (an unfiltered fabric list was 69 entries and
got truncated).

Not-signed-in signal: `window['__prophecy-csrf-token']` empty or HTTP 401. Report that as
`login: missing`; do not retry or navigate to a login form.

**Page reads (UI checks, §3b).** After every `navigate`, wait for a known test id of the target page before
reading: the orb flow's `waitFor` (fabric page: `[data-test-id="tabs-trigger-button-basic"]`, orb `ui/flows/open_fabric.yaml:8`),
polled with `probe-element.js` up to 30 s, and `pageBusy:false` (it includes the app loader
`[data="prophecy-logo-loader"]`, `frontend/core/src/data/rest/autorizedFetch.ts:27`). An empty read is never
evidence of absence: re-probe; still empty after 30 s → `unchecked`, not `missing`.

## 1. Login (user) — who is signed in on this env

- `rest('/api/get-user')` -> `{email, id, type, created, userState, invitationStatus}`; `id` is a
  string (verified live 2026-11-26). Source: `frontend/core/src/data/apis/api.ts:1062-1064`
  (`getUser`), shape `frontend/core/src/context/types.tsx:69-71` (`id`, `email`).
- Existence: `exists` when `id` is present; the row shows the returned `email`; `missing` when not
  signed in. The email is displayed in the table only, never stored in a file under the skill.
- Compare with the requested login: `node <plugin_root>/checks/run-init.mjs login --run-dir <run-dir> --live <email>`
  → `match` | `alias_match` (no `@` in the request, e.g. `+test`: the live email's local part contains it; the
  script rewrites the partial and `resolved.json` to the live email, source unchanged) | `conflict` (written into
  `resolved.json` as `login.conflict`, the gate asks) | `none` (no login requested).
- Keep `id` as `UID` for the calls below.

## 2. Team

- Query `getUserTeams($uid)` -> `User(uid){ _id teams{ _id name teamKind teamState admins{_id} } }`.
  Source: `packages/queries/src/common/queries/team.ts:29-50`.
- `teamKind` of a personal team is `ProphecyManagedPersonal`, other teams `ProphecyManaged` (verified live
  on staging 2026-11-26; still read it from the response). A user can have more than one personal team
  (their own and teams of accounts they belong to): `team: own` (default) = the personal team whose
  `name` starts with the signed-in email. Named team: match `name` or `_id`.
- Existence: `exists` when a team matches; else `missing`.

## 3. Fabric, by provider

- Query `UserFabricQuery($id)`, fabric block only:
  `User(uid:$id){ fabrics{ _id name team{_id name teamKind}
  SparkProviderInfo: aspects(aspect: SparkProviderInfo){AspectName AspectValue}
  SqlProviderInfoAspect: aspects(aspect: SqlProviderInfo){AspectValue AspectName}
  OrchestrationProviderInfoAspect: aspects(aspect: OrchestrationProviderInfo){AspectValue AspectName} } }`
  Source: `packages/queries/src/context/query.ts:20-52` (the `fabrics` block, line 41) and field list
  `packages/queries/src/data/apis/getUserFabricFields.ts:36-66`. The `SqlProviderInfoAspect` field is
  included only for SQL projects (`getUserFabricFields.ts:62-64`); the other aspects are always present.
- Provider of a fabric:
  | Provider | Where to read | Source |
  |---|---|---|
  | databricks / snowflake / bigquery (SQL) | `JSON.parse(SqlProviderInfoAspect[0].AspectValue).providerInfo.providerType` = `databricks` / `snowflake` / `bigquery` | `frontend/core/src/context/user.tsx:218-223`, enum `frontend/core/src/constants/sql.tsx:1-7` |
  | databricks / snowflake / bigquery (orchestration) | `JSON.parse(OrchestrationProviderInfoAspect[0].AspectValue).providerType` = `databricks` / `snowflake` / `bigquery` | `frontend/core/src/common/Fabric/utils.ts:171-176`, enum `frontend/core/src/common/Fabric/types/orchestration.ts:8-12` |
  | prophecy_in_memory | same orchestration aspect, `providerType` = `ProphecyManaged` | `frontend/core/src/common/Fabric/types/orchestration.ts:11`, label `frontend/core/src/constants/orchestration.ts:6` ("Prophecy In Memory") |
  | Spark (Databricks Spark) | `SparkProviderInfo` aspect present | `frontend/core/src/common/Fabric/utils.ts:140-143` |
  An aspect's JSON key path other than the ones cited is `UNVERIFIED`.
  Aliased form verified live 2026-11-26 (`$id: String!`; filter in-page, return only `{id,name,team,provider}`):
  ```js
  const u = await rest('/api/get-user');
  const d = await gql('query($id:String!){User(uid:$id){fabrics{_id name team{_id name} Orch: aspects(aspect: OrchestrationProviderInfo){AspectValue}}}}', { id: u.id });
  JSON.stringify(d.data.User.fabrics.map(f => ({ id: f._id, name: f.name, team: f.team.name,
    provider: JSON.parse((f.Orch[0] || {}).AspectValue || '{}').providerType })).filter(f => f.provider === 'ProphecyManaged'))
  ```
  Prophecy In Memory fabrics: `providerType === 'ProphecyManaged'`. Change the filter for another provider.
  Provider of the fabric a case actually used: look it up by `name` with this query; not found or no
  aspect -> `unknown`.
- Existence: `exists` when a fabric matches by `name` (or `_id`) AND its provider equals the row's
  provider; `missing` when no such fabric is in the user's list; name matches but provider differs ->
  `missing` with the reason "fabric <name> is <provider>, ticket needs <provider>".
- Default fabric (`fabric: null` in defaults) — pick rule, first that applies:
  1. file-source ticket: a fabric of the provider that HAS the needed connection kind (§3b, UI), any team the
     user belongs to; rule text `has <kind> connection`;
  2. a fabric of the provider in the personal team (§2), first by name; rule text `personal team`;
  3. a fabric of the provider in another team of the user, first by name; rule text `other team <name>`.
  None -> `missing` (gate asks). Record it: `node <plugin_root>/checks/run-init.mjs picked --run-dir <run-dir> --set fabric=<name> --rule "fabric=<rule text>"`
  (the personal team's real name the same way: `--set team=<name> --rule "team=personal team"`).
- Creating a fabric is out of scope for the gate: `POST /api/unified/fabric`
  (`frontend/core/src/data/apis/fabric.ts:63-65`) is a create call, never a check. A fabric is never
  `will_create`; absent -> `missing`.

## 3b. Connection (file-source tickets only) — UI check

For tickets whose repro needs a file source (S3, SFTP, ...), add a `Connection` row.

- `Fabric.orchestrationConnections` (`packages/queries/src/common/queries/fabric.ts:64-82`) and
  `GET /api/fabric/<id>/connections` (`frontend/core/src/data/apis/fabric.ts:49-56`):
  `UNVERIFIED (returned empty/404 live 2026-11-26)` — `[]` for four In Memory fabrics, HTTP 404 on staging 4.2.14. Never use them.
- **Check in the UI** (verified live 2026-11-26): `node <plugin_root>/checks/orb.mjs --route fabric_tab --param fabricId=<id> --param tab=connections --env <env>`
  → `navigate` → wait per "Page reads" above (tab button `[data-test-id="tabs-trigger-button-connections"]`) →
  probe/`find` the table `[data-test-id="orchestration-connection-form-table"]`; rows `[data-test-id^="row-"]`,
  cells `[data-test-id^="cell-<r>-<c>"]`: cell 0 = connection name, cell 1 = type (e.g. `s3 | S3`). Read only
  name + type of each row (`javascript_tool`, small return).
  Sources: table `frontend/core/src/pages/Fabric/orchestrationFabrics/OrchestrationConnectionForm.tsx:430`
  (rows = `connections` + `defaultConnection`, `:168-175`), tab `frontend/core/src/pages/Fabric/common/ConnectionsTab.tsx:12-49`,
  `row-<i>` `packages/ui-v3/src/Table/TableBase.tsx:322`, `cell-<r>-<c>` `packages/ui-v3/src/Table/hooks.tsx:797`,
  `tabs-trigger-button-<value>` `packages/ui-v3/src/Tabs/Tabs.tsx:173`.
- Existence: `exists` when a row's name equals the connection the ticket names, or (named by kind only, e.g.
  "an S3 connection") a row's type matches the kind case-insensitively — the table shows the matched name;
  `missing` when the loaded table lists none; `unchecked` when the table never loaded (30 s) or the tab is absent.
- Not yet a check — the API the tab's data comes from, cited but never run live (`UNVERIFIED`):
  `GET /api/orchestration/token/fabric/<fabricId>` → `{jwt}` (`frontend/core/src/data/apis/api.ts:1385-1389`), then
  `GET <protocol>//<orchestration provider url>/connections` with `Authorization: Bearer <jwt>` → `{Connections:[…]}`
  (`frontend/core/src/common/Fabric/Connections/api.ts:8-15`, `common/Fabric/OrchestrationFabric/api.ts:38-49`,
  host `common/Fabric/utils.ts:498-500`, url `common/Fabric/OrchestrationFabric/OrchestrationAuth.tsx:117,142`).
  It becomes the preferred check only after a run confirms it live and this file is updated.
- The `connection` row follows the fabric's source (`you` / `ticket` / `default`).

## 4. Project

- Query `ProjectDetailQuery($projectId)` -> `Project(uid:$projectId){ _id name team{_id name} language providerType pipelinesCount mainBranch }`.
  Source: `packages/queries/src/common/queries/project.ts:9-33`.
- By id (from a URL `.../metadata/ide/<id>` or a plain id): `exists` when `Project` is non-null.
- By name: query `ProjectListQuery($uid)` -> `User(uid){ projects{ _id name language providerType } }`.
  Source: `packages/queries/src/common/ProjectBrowser/query.ts:282-298`. `exists` on an exact `name` match.
- Also compare `providerType` with the run's provider: different -> reason in the table, `conflict`.
- No project given (you/ticket): look up `vf_<gid>_<provider>` by name (above) among the signed-in user's
  projects → found = reuse it (`exists`, value = that name); not found → `will_create` (the Chrome executor's
  `SETUP` case creates it, `phases/execute.md` §9 step 0). Never leave the key out.

## 5. Pipeline

- By id: `PipelineDetailQuery($uid)` -> `Pipeline(uid:$uid){ name _id path project{_id} }`.
  Source: `packages/queries/src/common/queries/pipeline.ts:59-67`.
- By name: `UserPipelineQuery($uid,$sortOrder,$sortColumn)` ->
  `User(uid){ pipelines(sortOrder:$sortOrder,sortColumn:$sortColumn){ _id name project{_id name} } sqlOrchestratorPipelines(sortOrder:$sortOrder,sortColumn:$sortColumn){ _id name project{_id name} } }`
  with `sortOrder: Descending, sortColumn: Created` (enum values: `packages/graphql-types/src/schema.graphql:5038-5046`).
  Source: `packages/queries/src/common/queries/pipeline.ts:110-120`, fields `pipeline.ts:84-107`.
  `exists` on an exact `name` within the resolved project's `_id`.
- No pipeline given (you/ticket): look up `vf_<gid>_pipe` in the resolved project → found = reuse (`exists`);
  not found, or the project is `will_create` → `will_create` (created by the executor's `SETUP` case, never by
  the gate). Names the skill invents are `vf_<gid>_<provider>` (project) and `vf_<gid>_pipe` (pipeline).

## 6. Deployed version

- `GET /release` (same origin, same `H`) -> `{"version": "releases_v4.2.14-<sha10>"}` (verified live
  2026-11-26). Source: `frontend/core/src/common/appVersion.ts:15-16` (the app polls it with
  `fetch('/release?time=…', {cache:'no-store'})`). Headless scripts read it too:
  `e2e-tests/shell_scripts/skills/verify_fix/ensure-repos.sh:39`.
- Version row (existence key `version`): `exists` when the deployed `releases_vX.Y.Z` matches the ticket's
  `releases/vX.Y.Z` or is newer; `missing` when older (gate: stop / block, reason `fix not deployed`; cases
  `blocked_needs: fix_not_deployed`); `unchecked` when either side is unknown.
- `/release` is the prophecy app build only. A fix in another service (orchestrator, knowledge graph) is a
  precondition (`preconditions.json`, `verify-fix:preflight` step 3), `unverified` unless its image/commit is
  confirmed: `kubectl --context <ctx> get deploy … -o jsonpath='{..image}'` read-only when the machine has
  access (never restart or edit), else the one preflight question.

## 6b. Browser

- Local: `exists` when `tabs_context_mcp` answers (Chrome extension connected), else `missing` (gate asks
  "connect Chrome, or run headless"). Jenkins: `exists` (headless driver).

## 7. Env

- `exists` when check 1 returned a signed-in user on this origin (the call itself proves the origin
  is reachable). No separate call.

## Recording

Each call made is appended to `preflight.json` `queries` as `{name, source}` with the exact
`path:line` re-read at run time (not the lines above if they moved).
