---
name: metagraph-pod-disk
description: Read-only proof of metagraph on-disk side effects (project/branch delete, externalProject cleanup): access, layout, procedures. Not for fixes with a UI or GraphQL surface.
last_verified: qa_automation@16acbdd1cd 2026-11-23
---
# Metagraph pod — on-disk side effects (read-only)

Use for fixes that only touch metagraph project-repos disk (project/branch delete, externalProject cleanup). No UI/GraphQL surface → proof is a disk listing.

## Access
- uitesting: context `twingate-aws-prophecy-poccluster`, ns `uitesting`; staging context not in kubeconfig by default (locate via AWS EKS). Always `--context`, `-c metagraph`.
- Pod name changes on restart: `kubectl get pods -n <ns> | grep metagraph`.
- Run `sh -c '...'` in SINGLE quotes so `$PROJECT_REPOS_PATH` (`/app/project-repos`) resolves in the pod. Never leave `<ns>` placeholders (zsh treats `<` as redirect).

## Layout
- `$PROJECT_REPOS_PATH/new/repositoryUID:N/userUID:U/branch:B` and `.../new/externalProject/repositoryUID:N/...`; aspects `/app/storage/aspects/projectUID:P`. Config `repositoriesPath` in `modules/metadataV2/mcommon/.../application.conf`.
- Find N: newest `ls -dt .../new/repositoryUID:* | head`, or log line `for repository uid : N` (in-pod psql may be permission-blocked).

## Procedures
- **Project delete:** ls both paths → delete in UI (or GraphQL with session cookie + `csrf-token`) → wait 5-90 s → ls = `No such file or directory`; log `RepositoryEntityDAO - Deleting directory <path> from disk for repository uid : N` (2 lines).
- **Branch delete:** only in Advanced Git mode (bottom-left branch menu). Deleting the CURRENT branch makes metagraph checkout main first and removes the external folder. To exercise the other path: checkout `main`, then delete a different feature branch from the IDE (not the Project Branches tab = local-copy cleanup, different code path). Metagraph logs NOTHING when the external folder is removed → disk listing is the only proof.
- **Admin cleanup APIs** (`removeInvalidReposFromDisk`, `cleanupStaleBranches`, `GitDef.scala:3027/:3097`) are super/support/cluster-admin only; +test gets "Access denied. Only super users, support users, and cluster admins can trigger stale branch cleanup." (dry-run = safe probe); non-admin `removeInvalidReposFromDisk` returns HTTP 200 `"Access denied to API."` with no GraphQL errors. Real cleanup deletes cluster-wide → needs super-user + explicit user OK.

## Verifications done
- 2026-11-12/13 — 1219784460798141 (externalProject cleanup) — uitesting delete PASS; branch-delete leak filed
