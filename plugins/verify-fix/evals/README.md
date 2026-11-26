# verify-fix evals

Two layers.

**1. Deterministic regression (`run-evals.mjs`).** Proves the decision modules in `checks/` give the same answer for everyone. It feeds fixed inputs to the real CLIs (`provider.mjs`, `resolve-config.mjs`, `gate.mjs`, `verdict.mjs`, `element-claim.mjs`) and compares with the expected result. No model, no network.
- `cases/*.json` (11): `{user, ticket, defaults, existence, host}` -> provider, gate decision, config-table lines, gate reasons.
- `verdict-cases/*.json` (6): ledger + plan rows -> rendered verdict (`PASS`, `PASS (partial n/m)`, `BLOCKED`, `FAIL`, `PASS (different provider: x)`), per-case verdicts, element-claim refusals.

**2. Model consistency (`model-matrix.sh` + `compare-matrix.mjs`).** Proves different Claude models resolve the same config and plan the same coverage for the same ticket. Each model runs `/verify-fix --dry-run <url>` (preflight + plan only, no browser, no Asana writes) under an empty `CLAUDE_CONFIG_DIR`, so no user memory or personal skills load. Pass = identical resolved fields, provider and gate decision; every plan row covered in each; zero selectors/claims without a cite.

## Run

```bash
node <plugin_root>/evals/run-evals.mjs            # one line per case, N/M, exit 1 on failure
node <plugin_root>/evals/run-evals.mjs --json     # machine output
node --test <plugin_root>/evals/                  # same suite + compare-matrix unit tests

# needs `claude` on PATH and auth in the environment (ANTHROPIC_API_KEY or CLAUDE_CODE_OAUTH_TOKEN)
<plugin_root>/evals/model-matrix.sh <ticket-url>...
VF_MATRIX_MODELS="sonnet opus" <plugin_root>/evals/model-matrix.sh <ticket-url>
<plugin_root>/evals/model-matrix.sh --print-only <ticket-url>   # show commands only
node <plugin_root>/evals/compare-matrix.mjs <plugin_root>/evals/out/<stamp>
```

Matrix output lands in `evals/out/<stamp>/<model>/<gid>/{preflight.json, plan.json|case-plan.json}` (gitignored). `compare-matrix.mjs` prints one markdown table per ticket and `CONSISTENT` or `DIFFERS: <rows>`; exit 1 if any ticket differs.

Add a deterministic case by dropping a JSON file in `cases/` or `verdict-cases/`; the suite picks it up (update the count in `run-evals.test.mjs`).

## Results

### Deterministic suite

| date | commit | cases | result |
|---|---|---|---|
| 2026-11-26 | a0b66d84ae | 17 (11 config + 6 verdict) | 17/17 |

### Model matrix

2026-11-26, ticket 1220859216990541 (`/verify-fix --dry-run`, same prompt, before round 3).

| row | Haiku | Sonnet | Opus |
|---|---|---|---|
| resolved table | env staging [you], login +test [you], team own [default], fabric/project/pipeline — [default], version 4.2.14.0 [ticket], browser chrome [you] | same | same (file nested `resolved.resolved`) |
| gate decision | ask | ask | ask |
| provider | prophecy_in_memory | prophecy_in_memory | prophecy_in_memory |
| plan rows | TP-01..03 verbatim from the ticket | same | same |
| case ids | REPRO, TP-01..03, CC-01..02 | REPRO, TP-01..03, CC-01 | REPRO, TP-01..03, CC-01..03 |
| mode | feature | feature | ticket |
| version | 4.2.14.0 (called a guess) | 4.2.14.0 (called a guess) | 4.2.14.0 (called a guess) |
| REPRO mapping | covers [TP-01] | covers [] | covers [] |
| corner cases | 2 | 1 | 3 |
| steps authored | none (every case `unexecutable`) | steps written, then blocked by precondition | none (every case `unexecutable`) |

Differences M1–M9 fixed in round 3.

After round 3 (2026-11-26, same ticket and prompt, Haiku vs Opus): identical on every row below.

| row | Haiku | Opus |
|---|---|---|
| preflight table | same | same |
| gate decision + reasons | ask, 11 reasons | ask, same 11 reasons |
| provider | prophecy_in_memory | prophecy_in_memory |
| mode | ticket | ticket |
| version | 4.2.14.0 | 4.2.14.0 |
| plan rows | TP-01..03 | TP-01..03 |
| case ids | REPRO, TP-01, TP-02, TP-03, CC-01 | REPRO, TP-01, TP-02, TP-03, CC-01 |
| REPRO rows | `[]` | `[]` |
| TP-01 | `same_run_as REPRO` | `same_run_as REPRO` |
| corner case | region validation in s3role/credentials.go | same function |
| steps on blocked cases | none | none |

Remaining differences N1–N9 (fix commit identity, precondition shape, default priority, PR files, task JSON shape, connection line, `preconditions` blocker, harness names, partial split) fixed in round 4; no re-run yet.

### Live run (Sonnet, Chrome)

| date | ticket | before | after | notes |
|---|---|---|---|---|
| | | | | |
