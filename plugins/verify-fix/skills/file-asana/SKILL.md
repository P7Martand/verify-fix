---
name: file-asana
description: Use to file a reproduced Prophecy bug in the Asana "QA Bugs" project with the standard QA template (Feature/PR, Env, Repro project, Steps, Expected, Actual, Root cause, Evidence), the right custom fields and section, and a mandatory MP4 repro attached — or to post a verify-fix verdict comment on the ticket. Use when the user says "file it", "raise a bug", "file P1/P2", or at the end of a verify-fix run. Works standalone. Not for reproducing the bug, judging a fix or writing the test plan.
user-invocable: true
allowed-tools:
  - Read
  - Write
  - AskUserQuestion
  - Bash(ffmpeg *)
  - Bash(ffprobe *)
  - Bash(node <plugin_root>/checks/*)
  - Bash(bash e2e-tests/shell_scripts/skills/verify_fix/asana-attach.sh *)
  - mcp__asana-pat-server__*
  - mcp__claude_ai_Asana__*
  - mcp__claude-in-chrome__*
---

# verify-fix file-asana

`<plugin_root>` = `${CLAUDE_PLUGIN_ROOT}` (this plugin's install dir). Commands run from the qa_automation repo root; pass `plugin_root` in every subagent prompt.

**Read only:** a local Chrome ticket run needs §0 (gate), and per bug §1–§5 (§5 "Record, Chrome" + "Attach, local"),
then §6–§7. Skip the Jenkins / headless lines.

Files reproduced bugs in **QA Bugs** (project `1201755380090772`) exactly the way QA files them.
One task per bug. Also posts the run's ticket comment. Paths are relative to the qa_automation repo root.

## 0. Gate (before any Asana write)

1. **Local, inside verify-fix:** the run message authorises only what it names:
   | Run message says | Done without the gate |
   |---|---|
   | "raise bugs" / "file bugs" | every reproduced bug draft is filed |
   | "post" / "comment on the ticket" | the ticket comment is posted |
   | "close" | the ticket is closed (after the comment) |
   Anything not named (bugs, comment, close) goes through the end-of-run gate: ONE question listing only the
   unnamed writes (bug drafts with title + priority, the comment draft — its verdict is recomputed after filing, §6 —
   close): "File which bugs / post the comment / close?". Everything named → no question. Never close a ticket the run message did not name.
2. **Local, standalone:** file only after the user said to file ("Yes, file P2", "raise these").
   "Don't raise yet" → conclude only.
3. **Jenkins:** file only when `FILE_BUGS=true`; post comments only when `POST_COMMENT=true`.
   Otherwise write each drafted bug (title, template, priority) into the report and stop. The
   Jenkinsfile enforces this: unticked flags `--disallowedTools` the Asana create/update/comment
   tools and `asana-attach.sh`. A denied tool means "not allowed in this run" — never work around
   it (no curl/REST to Asana). Never read creds from ticket text. Jenkins never asks.
4. File only what was **reproduced** (or a code-confirmed defect the user approved; note the
   confidence in Root cause).
5. **Dedupe first:** `asana_search_tasks` in project `1201755380090772` with 2–3 title keywords.
   A match → comment on it instead of filing (Jenkins: only with `POST_COMMENT=true`).
6. **MP4 is mandatory.** Every reproduced bug ships with an MP4 repro attached (step 5). Record
   while reproducing; a repro that ran without a recording is redone once with the recorder on. A
   bug is not done until its MP4 is attached and the Evidence line names it. Only a code-confirmed
   bug with no UI repro is exempt; the report says so.
7. **A case tied to a filed bug is Fail**, never Partial: record the bug with
   `run-init.mjs annotate … --bug-gid <gid>` (§6 step 1), never by editing `ledger.json`
   (`checks/verdict.mjs` applies the `bug_gid` in `annotations.json` and counts the case `fail`).

## 1. Collect

Ask only locally, only what is missing; inside verify-fix and on Jenkins take it from the ticket,
the preflight table and the run.

| Item | Example |
|---|---|
| Parent / feature ticket gid | 1219767774870611 |
| PRs | FE prophecy-frontend#15167, BE prophecy#20947 |
| Env | staging.cloud.prophecy.io, FE `releases_v4.2.14-b1f0a290f9`, team, fabric |
| Repro project / pipeline | project name (id) / pipeline (link to the Prophecy project) |
| Priority | P0 / P1 / P2 / P3 (severity of the bug, not test importance) |
| Team | Frontend / Backend / Transpiler … (owning team of the root cause) |
| Release tag | the ticket's release, e.g. 4.2.14.0 |
| Section | the feature's section if one exists, else Placeholder |
| Assignee | optional, match sibling bugs in the same section |

## 2. Title

`[<Feature name>] <user-visible symptom, one line>` — symptom first, in user terms, not code
terms. No trailing period.

## 3. Description (html_notes)

Exact skeleton and order. Every section is required; write "n/a" for one that does not apply,
never drop it.

```html
<body><strong>Feature:</strong> <a data-asana-gid="PARENT_GID"/> (FE prophecy-frontend#NNNN, BE prophecy#NNNN)
<strong>Env:</strong> staging.cloud.prophecy.io, FE releases_vX.Y.Z-<sha>, team <team>, fabric <fabric>
<strong>Repro project/pipeline:</strong> <a href="https://<env>/metadata/sql/<projectId>?entity=pipeline&amp;name=<pipeline>"><project name> (<projectId>)</a> / <pipeline> → <gem>

<h2>Steps</h2><ol><li>…</li><li>…</li></ol>
<h2>Expected</h2><ul><li>…</li></ul>
<h2>Actual</h2><ul><li>…</li><li>Exact error text / generated SQL in <code>…</code>.</li><li>Control: <same steps with the one variable changed> → <result>.</li></ul>
<h2>Root cause</h2><ul><li>FE: <file/function, what it does wrong></li><li>BE: <file/function></li><li>Confidence: confirmed on staging | code-read only, needs verification</li></ul>
<strong>Evidence:</strong> <what is attached and what it shows></body>
```

Written for the developer; it must make sense without any QA tooling context:
- Reference only what a developer can open: Prophecy project/pipeline links, repo PRs
  (`prophecy-frontend#NNNN`), repo files/functions, the build/env.
- Never mention verify-fix, `.verify-fix-runs`, local paths, the Downloads folder, worktrees, QA
  scripts or harness names.
- **Evidence** names only what is attached and what each item shows. Upload first (step 5), then
  set the line with `asana_update_task`. Never write "no evidence" or a local path.
- **Steps:** Prophecy UI terms (gem names, tab names such as "Write Options → Advanced → On
  Schema Change"), never component or class names; exact inputs (tables, expressions, columns);
  reproducible without reading code.
- **Expected:** the behaviour the ticket or spec promises; quote the ticket if it states it.
- **Actual:** the exact error message or generated SQL, plus a **control** run when one exists
  (same steps, one variable changed, showing the boundary of the bug).
- **Root cause:** the technical why (file/function, FE vs BE). Standard upstream behaviour (dbt,
  Spark) → say so and frame the bug as a UX/guard-rail gap.
- html_notes: wrap in `<body>`; `<p>` is rejected (use newlines, `<strong>`, `<h2>`, `<ol>`,
  `<ul>`, `<code>`, `<a>`); escape `<`, `>`, `&` inside code as `&lt; &gt; &amp;`; link the parent
  as `<a data-asana-gid="…"/>`.

## 4. Create

`asana_create_task` (Asana MCP on both hosts; Jenkins only with `FILE_BUGS=true`) with
`project_id`, `section_id`, `name`, `html_notes`, optional `assignee`, `custom_fields` as a JSON string:

```json
{"1202537489467571":"<Priority option>","1201261008982076":"1201261008982077","1201335469577294":"<Team option>","1205015191658621":["<QA Release Tag option>"],"1208168245233652":["<QA person option>"],"1204619799988289":["<QA person option>"],"1205056162531651":"1205056162531653"}
```

| Field | Field gid | Options |
|---|---|---|
| Priority* | 1202537489467571 | P1 `1202537489469607`, P2 `1202537489469688`; others via `asana_get_project` custom_field_settings |
| Type* | 1201261008982076 | Bug `1201261008982077` |
| Team | 1201335469577294 | Frontend `1201952269921494`, Transpiler `1201335469577299`; others: look up |
| QA Release Tag (multi) | 1205015191658621 | 4.2.14.0 `1219433282180703`; a new release: look up |
| QA Assignee (multi) | 1208168245233652 | `<QA person option>` — see below |
| Reported by (multi) | 1204619799988289 | `<QA person option>` — see below |
| Engr Status | 1205056162531651 | To Do `1205056162531653` |
| QA Type | 1205347177757280 | Feature Testing `1206506019441404` is disabled: omit the field |

`<QA person option>` is never a hard-coded person. Local → the signed-in Asana user from `get_me`
(claude.ai Asana MCP; with only the PAT server, the token owner) → the enum option with that
user's name in `asana_get_project` custom_field_settings, for both fields; no matching option →
omit both keys. Jenkins → omit both keys (the service token is not a QA person; Asana still
records it as creator).

Sections: Placeholder `1209373112876684`; per-feature sections (e.g. "4.2.14.0 - <feature>") via
`asana_get_project_sections`. Assignee seen: Aakansha `1208935007737618`. A create that fails on
one field (disabled option, multi-enum passed as a string) → fix or drop that field and retry;
never drop all custom_fields.

## 4b. Priority reset (right after create)

A QA Bugs rule sets Priority* to P1 about 4 s after any create (a new P2 becomes P1). Wait ~5 s,
read the task, and re-set Priority with `asana_update_task` if it differs. It stays; the rule
fires only on create.

## 5. Repro video (MP4, mandatory)

**Record, Chrome:** start `gif_creator` (`start_recording`) on the tab before step 1, screenshot
as the first frame, perform the exact Steps (same names, same inputs), screenshot after each key
action and on the final wrong state. A bug that depends on a slow response: widen the window
(e.g. delay the Copilot/LSP message) and say so in Actual. `stop_recording`, then `export` with
`download: true` as `<bugid>_<slug>.gif`, and convert:
`ffmpeg -y -i <in>.gif -movflags +faststart -pix_fmt yuv420p -vf "scale=trunc(iw/2)*2:trunc(ih/2)*2,fps=10" -c:v libx264 <out>.mp4`
Keep it under ~10 MB locally (lower fps or scale to 1280 wide); 100 MB hard limit on Jenkins.
**Headless / Jenkins:** the driver's recording or the run's walkthrough MP4 is already MP4; skip the conversion.

**Attach, Jenkins (no Chrome):** `bash e2e-tests/shell_scripts/skills/verify_fix/asana-attach.sh <task_gid> <file.mp4>`.
Needs `ASANA_TOKEN` (Jenkins credential, never logged or archived); prints the attachment gid;
refuses files over 100 MB. Non-zero exit → report the attach as failed; the bug is not done.

**Attach, local (Chrome drop zone)** — the comment composer's file input is `accept=image/*` and
silently ignores MP4:
1. Open `https://app.asana.com/1/711615303573503/project/1201755380090772/task/<gid>`.
2. Inject a temp input: `const i=document.createElement('input'); i.type='file'; i.id='__vfvid'; i.setAttribute('aria-label','vf video'); document.body.appendChild(i);`, `find` it, `file_upload` the MP4.
3. Build a `DataTransfer`, `dt.items.add(i.files[0])`, dispatch `dragenter`, `dragover`, `drop`
   (`new DragEvent(type,{bubbles:true,cancelable:true,dataTransfer:dt})`) on
   `.UploadDropTargetAttachmentWrappingTextEditor` (fallback: the description editor). It shows as
   "Video File · Download". Confirm with `asana_get_attachments_for_object`.
4. Optional: post 1–3 key screenshots as a comment via the `input[type=file]` inside
   `.CommentComposerEditor-textEditor` (not the page's first file input, which is a custom
   field), then Comment.

**Evidence line:** `asana_update_task` html_notes naming what is attached and what it shows, e.g.
`Repro video (MP4, 45 s) attached: Save → Add Description → name reverts to Reformat_1.`

## 6. After filing: annotate, recompute, then comment (verify-fix runs; this order only)

Inside verify-fix, per ticket, after every bug of that ticket is filed (§4–§5) and before any comment is posted:
1. Per filed bug, from the repo root:
   `node <plugin_root>/checks/run-init.mjs annotate --run-dir RR/<gid> --case <case id> --bug-gid <task gid>`
   → `RR/<gid>/annotations.json`. Never edit `ledger.json` (a rebuilt ledger drops it; the annotation survives and wins).
2. Re-run the verdict: the `verify-fix:report` step 2 command (`checks/verdict.mjs … --out RR/<gid>/ticket-verdict.json`).
   Never edit `ticket-verdict.json`.
3. REPORT.md: add each bug gid + priority to the Bugs section; set the `**Verdict:**` line to the new `rendered`, verbatim.
4. Rebuild the comment draft from the new `ticket-verdict.json` `rendered`: `Verdict <rendered> on <env> <version>` + 2–4
   evidence bullets + "Walkthrough MP4 attached". A draft written before the bugs were filed is discarded.
5. Only then post the comment, under the §0 gate: local after the one question (or the run message said to post),
   Jenkins only with `POST_COMMENT=true`. Attach the walkthrough MP4 the same way as §5 (Jenkins
   `asana-attach.sh <ticket_gid> <mp4>`, local drop zone). Close the ticket (`asana_update_task` `completed: true`)
   only when the run message said "close" or the user chose close at the §0 gate; never otherwise.
6. This skill never removes `RR/ACTIVE`: `verify-fix` does it as the run's last step, after Phase 7
   (`run-init.mjs done` refuses while REPORT.md's Verdict line differs from `ticket-verdict.json`).
No bug filed for a ticket → steps 4–5 with the report's verdict as is.

## 7. Record and report

- Keep local bookkeeping (run reports, file paths) out of Asana.
- Reply with a link per task, `https://app.asana.com/1/711615303573503/project/1201755380090772/task/<gid>`,
  plus priority, team, section, assignee, and that the MP4 is attached (length) — or name the bug
  with none and why.
- Decisions never read the user's home directory, memory or personal skills. Two exceptions only: (1) `measure-run.py` reading the session transcript (metric only); (2) the executor collecting a `gif_creator` download from the browser's download folder into the run dir.
