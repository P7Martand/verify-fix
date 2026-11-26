---
name: element-claims
description: Protocol for any claim about a UI element (present, absent, scrollable, not scrollable, disabled). Follow literally; screenshots are never evidence for these claims.
last_verified: prophecy-frontend@440222287598 2026-11-26
---

# Element claims

Applies to every model, every run. A claim that skips a step is `UNVERIFIED`; the case is `blocked`, never PASS or FAIL.

## Never
- Never infer "absent" or "not scrollable" from a screenshot. A screenshot shows the viewport only.
- Never claim without a source cite (`file:line` in the frontend checkout) AND probe JSON.
- Never write `data-testid`. The app uses `data-test-id`. Selector: `[data-test-id="x"]`.
- Never treat `selector-index.json` as proof. It is a cache for the headless driver, SHA-pinned, can be stale.
- Never call a found-but-hidden element "present". `present` needs `found:true` and `visible:true`.
- Never read a page before it has loaded, and never treat an empty read as absence (see step 0).

## Steps
0. **Wait after every navigation.** Before any read or probe, wait for a known test id of the target page (the orb
   flow's `waitFor`, e.g. `[data-test-id="tabs-trigger-button-basic"]` for a fabric page, orb `ui/flows/open_fabric.yaml`):
   probe it every ~1 s up to 30 s until `found:true`, `visible:true`, `pageBusy:false`. `pageBusy` includes the app loader
   `[data="prophecy-logo-loader"]` (prophecy-frontend `frontend/core/src/data/rest/autorizedFetch.ts:27`). Not loaded
   after 30 s → the claim is `UNVERIFIED`, the case `blocked` ("page did not load"). An empty result is never evidence
   of absence (a fabric Connections table appeared ~6 s after `navigate`, live 2026-11-26).
1. **Locate in source.** Lookup order: orb-knowledge `ui/flows/*.yaml` -> `ui/routes.yaml` -> this KB (`navigation.md`, `selector-index.json` as hint only) -> grep the frontend checkout at the ticket's version:
   `grep -rn 'data-test-id' <checkout> | grep <id>`, then read the component for render conditions (flag, edition, provider, role). Record `path:line`. This is `sourceCite`.
2. **Probe live.** Paste `checks/probe-element.js` into the page via the browser "run JavaScript" tool as plain code (not `eval`, staging CSP blocks it):
   `(<file contents>)({testId:'x'})` or `({text:'Save'})` or `({css:'.foo'})`; `frame:'iframe#id'` probes inside a same-origin iframe.
   Output also echoes `query:{testId,text,css}` and `frame`. Exactly one of testId/text/css is required: none -> `error:'no_query'`; invalid css -> `error:'bad_selector'` (both count for nothing, `probe_error`).
   Returns: `found, count, visible, inViewport, disabled, rect, scrollableAncestors[], virtualized, hiddenBy[], pageBusy`.
3. **Before "absent"** (all of these; every probe used must be well-formed, no `error`, `pageBusy:false`, `found:false`):
   a. `pageBusy:true` -> wait, re-probe until false. A probe with `error` (e.g. `frame_inaccessible`) or a `scrolled.error` counts for nothing (`probe_error`).
   b. Each `hiddenBy` entry blocks `absent` until gone on the last main-document probe: expand `collapsed`, click `inactive_tab`, open `overflow_menu`. `shadow_root` (closed custom element) cannot be searched: absence stays blocked, say so.
   c. Each `iframe` entry: probe inside it with `frame:'<selector>'` and do steps a-e there too (output has `frame`). Cross-origin iframe -> blocked (`iframe:<selector>`). A frame probe never certifies the main page.
   d. Scrollers: each `scrollableAncestors[]` has `axis` (`y`, `x`, `both`). For every scroller seen in any probe, one probe per axis at the end, taken from a qualifying probe in the same frame:
      `({testId:'x', scrollTo:{selector:'<selector>', to:'end'}})` for y, add `axis:'x'` for horizontal. Needs `scrollTop + clientHeight >= scrollHeight` (x: `scrollLeft + clientWidth >= scrollWidth`), judged against the LATEST probe's `scrollHeight`/`scrollWidth`: if the list grew (infinite scroll), scroll to the new end again until it stops growing.
   e. Scroller with `virtualized:true`: scan from top to end with `to:'next'` (one `clientHeight` per step), then re-probe WITHOUT `scrollTo` after each step (rows render after the scroll; wait ~50 ms). Probes must cover `scrollTop` 0..end with gaps <= `clientHeight`, all `found:false` (`virtualized:<selector>`).
   f. `scrollersTruncated` or `textTruncated` true -> narrow the search (use `testId`/`css`) and re-probe; absence is blocked until false.
   g. Last probe `found:false` -> absence is evidenced.
   When the element is not found, the probe lists the page's scrollers (cap 60) and open shadow roots are searched. Scrollers with zero size or `display:none` are ignored by probe and gate.
4. **Scrollable / not scrollable** come from probe numbers: scrollable = an ancestor with `scrollHeight > clientHeight` (or width) and overflow auto/scroll. Not scrollable = a found probe with no such ancestor.
5. **Record** `sourceCite` + the probe JSON(s) in the evidence ledger, then run the gate:
   `node <plugin_root>/checks/element-claim.mjs` (CLI: `--claim … --target … --source-cite … --probes …`) is also a module: `claimAllowed({claim, probes, sourceCite, target})` -> `{ok, missing[]}`. `target` = the same `{testId?|text?|css?}` you probed with (or a testId string). Only probes whose `query` matches count; none match -> `probe`. `target` is REQUIRED for `absent` (missing -> `target`); optional for other claims.
   `missing` entries: `source`, `probe`, `probe_error`, `found`, `visible`, `disabled`, `busy`, `hidden:<kind>:<selector>`, `iframe:<selector>`, `scroll:<selector>`, `scrollx:<selector>`, `virtualized:<selector>`, `scrollers_truncated`, `text_truncated`, `contradicted:*` (frame scrollers are prefixed `[<frame>] `). Fix each, re-probe, re-ask. Do not state the claim while `ok:false`.

## Claim rules (enforced by `claimAllowed`)
| claim | needs |
|---|---|
| absent | sourceCite; `target`; last main-document probe well-formed, `found:false`, `pageBusy:false`, `hiddenBy` empty (iframes need own frame probes), no truncation; every scroller axis probed at its end; every virtualized scroller scanned 0..end |
| present | sourceCite; last probe `found:true` and `visible:true` |
| disabled | sourceCite; a probe with `found:true` and `disabled:true` |
| scrollable / not_scrollable | sourceCite; a found probe with ancestor numbers agreeing with the claim |
