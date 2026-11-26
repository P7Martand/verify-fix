---
name: backend-pod-logs
description: Read-only kubectl pod-log verification for backend-only fixes: rules, failure modes, confirmed log signatures. Not for UI-visible fixes and never for changing cluster state.
last_verified: qa_automation@16acbdd1cd 2026-11-23
---
# Backend pod-log verification (read-only kubectl)

Use when a fix is BE-only / invisible in the UI (perf shortcut, cache, background sweep). Prove the code path via pod logs.

**Rules:** read-only only (`get`/`logs`/`exec ls`), always `--context <ctx>`, never change current-context, never restart/patch without asking the user (see `pitfalls.md` "Cluster feature-flag flips").

## Common failure modes
- Pods rotate logs within minutes and change name on redeploy → run `kubectl logs -f` into a file with a self-restarting follower that re-resolves the pod name.
- After a staging restart, old-pod logs don't carry over → re-grep the NEW pod.
- All fan-out agents share one userId → filter by projectId/sessionId (read sessionId from the log right after connect) + timestamp.
- Grep between UI actions (reload / edit plain gem / edit target gem) and keep the raw filtered streams as evidence.

## Signatures confirmed (4.2.14 staging, 2026-11-19)

### edweb — DBT Jinja resolver fast path (prophecy#20966)
`[DBT-RESOLVE]` appears ONLY for gems whose SQL contains Jinja (`{{ }}`/`{% %}`); plain gems (even with `{# desc #}`) produce 0 lines. Line shows resolved value + ms (`resolved to 2, 47.2ms`). 29-gem chain: 87 builds, 0 resolver calls.

### edweb — SQL codegen cache (prophecy#20952)
- Per-gem `HIT`/`MISS` keyed on `<gem>##<id>`; model level `[MODEL-CODEGEN] pipeline=<p> models=N reused=R generated=G`. `Python codegen cache HIT/MISS` never appears for SQL/In-Memory (grid gems use the SQL cache).
- Expected: edit one gem → MISS on it + downstream, others HIT; first call after a rebuild may MISS once. Gem-dialog edit → `reused=1 generated=1`. Errors never cached. Cache survives edweb restart (Ehcache `/app/cache`). Shared across projects with identical gem settings.
- Procedure: new SQL project on 15045 → Agent builds 2-model pipeline → "Save to draft" → reload 2-3× (expect `reused=N generated=0`) → edit via (a) gem dialog, (b) Code View → Visual, (c) AI edit; hash Code view text for byte-identity. Grounding: `ModelCodeGenCache.keyFor` in `DbtSqlCodeGen.scala`.

### orchestrator — `prophecy_tmp__` zombie sweep (prophecy-orchestrate#2957)
- Lines: `Pre-allocated sandbox ... sessionId=<id>` (connect); `sweep.go:147 dropped zombie <catalog.schema.table> (created <ts>)`; summary `dropped N zombie temporary table(s) on fabric <id>`. Failed list/connect logs WRN `connect failed` / `listing ... failed` and STILL logs `dropped 0 ...` (24 h throttle slot consumed).
- Rules: `prophecy_tmp__<id8>__<pipeline>__<gem>` older than 30 min dropped (tables + views) in the fabric's default schema only; other prefixes / no-separator names kept. Fires only on interactive websocket connect (`SweepIfDue`), once per fabric per 24 h / orchestrator lifetime; reconnect, 2nd project, in-IDE fabric switch, scheduled/API runs don't sweep.
- Harness: create fixtures via Agent-chat SQL `CREATE TABLE prophecy_tmp__deadbeeN__demo__gem_1 ...` (unique N per agent/fabric), read `created` from `information_schema.tables`, wait ≥31 min, first IDE connect on a fresh fabric.
- Orphans: killing only the orchestrator pod orphans nothing (new orchestrator deletes old sandbox pods → they drop their tables). Real orphan = SIGKILL the session's `go-operator-sandbox-<x>` pod (ask user first), then close tab. Normal tab close drops tables itself (ws code 1001).
- Databricks lower-cases names, so case-folding is only exercised on Snowflake. Grounding: `config/default.yml:745-748`, `connection_handler.go:563`.

## Verifications done
- 2026-11-19 — 1219901028352350 (DBT Jinja fast path) — staging 33/37
- 2026-11-19 — 1219881785016537 (codegen cache `_row_id`) — staging 21P/3Partial/1Blocked
- 2026-11-19 — 1220567046556835 (temp table sweep) — staging 28/34
