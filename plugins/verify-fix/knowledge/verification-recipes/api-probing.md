---
name: api-probing
description: How to verify through public REST (PAT) and session GraphQL: auth, error shapes, proof patterns. Use for API-level fixes and UI-free setup; not for UI element claims (element-claims.md).
last_verified: qa_automation@16acbdd1cd 2026-11-23
---
# API-level probing — public REST (PAT) + session GraphQL

Use for public endpoints (e.g. `PUT /api/fabrics/{id}/credentials`) and for setup/teardown without the UI. Route ground truth: `prophecy/modules/app/conf/routes`.

## Auth
- PAT: ASK the user before minting; session-only; delete after and verify 401.
- Browser session: header `csrf-token` from `/api/get-session` (missing → HTTP 400 empty body); stable across calls. Password API login as +test may 401 while the Chrome session works → use the session.
- Staging CSP blocks eval/`new Function` in injected helpers (see `pitfalls.md`).

## Error shapes (staging 2026-11-19)
- No/random token → 401 `{"code":"AUTHENTICATION_FAILED","message":"Token is not provided."}` / "Invalid JWT token."; DELETED token → 401 EMPTY body.
- Non-admin team member → 403 `ACCESS_DENIED`; wrong/hidden entity → 404 `ENTITY_NOT_FOUND` (hidden == missing).
- Wrong HTTP method → Play HTML "Handler Not Found" 404. GraphQL bad input → HTTP 200 + `errors[0].message:"Internal server error"`.

## Proof patterns
- "Nothing changed": snapshot GET `/api/orchestration/fabric/<id>/connection` before/after; check no response echoes submitted secrets.
- Read-only aspect `SqlFabricCredsInfo` always returns password `""` → can't prove a password rewrite from a read; prove via a run (`SELECT CURRENT_USER()`) after reload.
- No cluster-admin account → cluster-admin paths = Blocked, never faked.
- API-only repros: inject an on-page request/response panel and record it (the recorder doesn't capture REST).

## Verifications done
- 2026-11-18 — 1217852718561270 (fabric creds API) — staging 28/35
