# verify-fix

Claude Code plugin that validates an Asana ticket on the Prophecy web app in one shot: it shows what it
will use before it starts, runs the exact repro and every row of the QA test plan on the ticket's own
provider, and computes the verdict from recorded evidence.

Version 3.2.0 · mirror of `SimpleDataLabsInc/qa_automation`, branch `verify-fix/v3.1` (PR #2038).

## Skills

| Skill | Use it for |
|---|---|
| `/verify-fix:verify-fix <asana url…>` | Full run: preflight → plan → execute → report → bugs → KB |
| `/verify-fix:preflight` | "What will this run use?" — env, login, team, provider, fabric, project, pipeline, version, preconditions |
| `/verify-fix:testplan` | Build a QA test plan for a ticket |
| `/verify-fix:report` | Recompute a verdict and report from a run's ledger |
| `/verify-fix:file-asana` | File a QA bug with the standard template and MP4 |
| `/verify-fix:kb` | Knowledge lookup order, write-back and freshness check |

Agents: `verify-fix:understand`, `verify-fix:executor`, `verify-fix:reporter` (models pinned).

## Install

```bash
claude plugin marketplace add P7Martand/verify-fix
```

```bash
claude plugin install verify-fix@verify-fix
```

The repo is private: `gh auth login` and `gh auth setup-git` first.

## Requirements

- **Run from a `qa_automation` checkout.** The helper scripts, the headless driver, Jenkins job and default
  credentials stay there (`e2e-tests/shell_scripts/skills/verify_fix/`). Set `QA_AUTOMATION_DIR` when the
  current directory is not that checkout.
- Chrome with the Claude extension, signed in to the target environment. The plugin never signs in or out.
- Asana connector (or `ASANA_TOKEN` for the repo's `asana-pat-server`).
- Optional: a local clone of `orb-knowledge` (`ORB_KNOWLEDGE_DIR`, or next to the qa_automation checkout).
- `node` 20+, `python3`, `gh`, `jq`, `ffmpeg`.

## What a run guarantees

- Your run message beats the ticket; the ticket beats defaults. Every value is shown with its source.
- One preflight question at most, asked only when something is defaulted, picked, unchecked or about to be created.
- Provider is binding: `databricks`, `snowflake`, `bigquery`, `prophecy_in_memory`.
- A claim that an element is present, absent, scrollable or disabled needs a source cite and an in-page probe.
- Verdicts are `pass / fail / blocked / skipped`, rendered with coverage `N/M`, computed by script.
- A stop hook keeps a run from ending before preflight, ledger, verdict and report exist. It does nothing in other sessions.

## Status

- Deterministic checks: 242 node tests, 17 eval cases, 18 hook tests pass.
- Same dry-run prompt on Haiku, Sonnet and Opus gives the same preflight, provider, plan rows and cases
  (`plugins/verify-fix/evals/README.md`).
- Not yet proven: a complete live Chrome run end to end, and the plugin installed from this repo on a second machine.
- `plugins/verify-fix/knowledge/` is a snapshot; knowledge write-backs land in qa_automation.

## Updating this mirror

Do not edit `plugins/verify-fix/` by hand.

```bash
python3 -I tools/export-from-qa-automation.py /path/to/qa_automation
```

Tests, from the qa_automation checkout:

```bash
for f in /path/to/verify-fix/plugins/verify-fix/{checks,evals}/*.test.mjs; do node --test "$f"; done
```
