---
title: 'Pinch to zoom everywhere; double-tap a change to open its line'
type: feature
ticket: ''
created: '2026-12-12'
status: done
baseline_revision: 'd0d3940a639cc510d90c771c03e75637658b198d'
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** Only the chat zooms with a pinch; code and lists are stuck at one size. From a diff there is no quick way to see the changed line in the whole file.

**Approach:** The chat's pinch-to-zoom extends to every text screen except Settings, with one remembered size per kind. Double-tapping a line in a diff opens the file view at that line, read-only. Success: pinching a diff resizes the file view's text too but not the chat; double-tapping a changed line lands on it in the file view.

## Boundaries & Constraints

**Always:**
- Decision (the user, 2026-12-12): three remembered sizes — **chat** (as today), **code** (file view and diff share it), **lists** (Files, Search, Changes, Sessions and Projects). Settings never zooms.
- Decision (the user, 2026-12-12): Settings shows a row per size — Chat, Code, Lists text size — each with A− / A+ / Reset, built like today's chat row.
- The pinch keeps the reader's place (the content under the pinch centre stays put), as the chat's does; same limits and steps as the chat (`app/utils/chatScale.ts`).
- Decision (the user, 2026-12-12): double-tapping a line in the diff (live or "then") opens the file view at that line, read-only (never edit mode), the line centred and marked like a search hit; ‹ back returns to the diff. A removed line opens at the line where its removal sits.
- A single tap and scrolling in the diff behave as today; a double tap never zooms the browser.
- Decision (the user, 2026-12-12): tapping a change card whose moment is the same as now (its staged and working blobs equal the current index entry and working file) opens the live diff instead of "then", with the nod bar, so the change can be accepted or rejected at once.
- Decision (the user, 2026-12-12): the chat keeps following new items unless the user scrolled up (content growth never un-pins it).

**Never:** Zooming Settings, the header or the prompt bar; a size per screen; changing the nod bar's buttons.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| Z1 | Pinch code | pinch out on a diff | diff text grows; reopening a file view shows it at the same size; chat unchanged | — |
| Z2 | Pinch a list | pinch out on the Search sheet | Search, Files, Changes, Sessions and Projects text all larger; code and chat unchanged | — |
| Z3 | Remembered | pinch code, reload | same code size | storage unavailable: 100%, no error |
| Z4 | Settings | A+ on the Code row | code size one step up; Reset puts it to 100% | — |
| Z5 | Settings | pinch on Settings | nothing zooms | — |
| J1 | Added line | double-tap working line 42 in a diff | file view, line 42 centred and marked, read-only; ‹ back → the diff | — |
| J2 | Removed line | double-tap a removed line before working line 10 | file view at line 10 | — |
| J3 | Deleted file | double-tap in a deleted file's diff | nothing opens (no file) | — |
| N1 | Then = now | tap a change card whose file is unchanged since | the live diff opens, with the nod bar | file changed since: "then" as today |
| J4 | Single tap | one tap, or a scroll | nothing opens | — |

</frozen-after-approval>

## Code Map

- `app/composables/useChatScale.ts`, `app/utils/chatScale.ts` -- the chat's scale (`--chat-scale` on `<html>`, localStorage `omnod.chatScale`, clamp 0.8–2, step 0.1). Generalise to a scale per kind (`chat`, `code`, `lists`) with keys `omnod.chatScale` (kept, so today's size survives), `omnod.codeScale`, `omnod.listScale`, and CSS vars `--chat-scale`, `--code-scale`, `--list-scale`.
- `app/components/ChatStream.vue` lines ~40–80 -- the pinch (two pointers, keep-place, save on end). Lift into a shared composable (e.g. `usePinch(el, kind)`) and use it from ChatStream, FileView, DiffView and the sheets.
- `app/utils/editor.ts` `codeTheme` (`fontSize: '0.875rem'`) -- multiply by `var(--code-scale)`; after a size change call `view.requestMeasure()` so CodeMirror re-measures lines.
- `app/assets/omnod.css` -- the sheet/list text sizes (`.sheet`, `.plist`, `.find-*`, session and project lists) multiplied by `var(--list-scale)`.
- `app/components/SettingsScreen.vue` -- the chat size row; add Code and Lists rows alike.
- `app/components/DiffView.vue` -- the `unifiedMergeView`; doc lines are the working file's lines; removed lines are widgets (`.cm-deletedChunk`) placed before a doc line (`posAtDOM` / `lineBlockAt`).
- `app/app.vue` `openFile(path, line?)` (story 3.2) -- opens the file view at a line, marked; push it over the diff layer so ‹ back returns.
- Viewport meta: check the page already blocks the browser's own pinch/double-tap zoom (`touch-action`), so only Omnod's pinch runs.

## Tasks & Acceptance

**Execution:**
- [x] `app/utils/textScale.ts`, `app/composables/useTextScale.ts` (replacing the chat-only pair; keep the old key) -- three scales.
- [x] `app/composables/usePinch.ts` -- the pinch from ChatStream, shared; ChatStream uses it.
- [x] `app/components/FileView.vue`, `DiffView.vue`, `app/utils/editor.ts` -- code pinch, `--code-scale`, re-measure.
- [x] `app/components/FilesSheet.vue`, `SearchSheet.vue`, `ChangesSheet.vue`, `SessionList.vue`, `ProjectPicker.vue` + `omnod.css` -- list pinch, `--list-scale`.
- [x] `app/components/SettingsScreen.vue` -- three size rows.
- [x] `app/components/DiffView.vue` + `app/app.vue` -- double tap (two taps within ~300 ms and a few px, not a scroll) → `openFile(path, line)` over the diff.
- [x] Tests: scale utils (clamp, keys, old key kept), pinch helper, DiffView double tap → emits open with the right line (added, removed, single tap ignored).
- [x] `EXPERIENCE.md` -- pinch on every text screen but Settings; Settings rows; double tap in the diff.

**Acceptance Criteria:**
- WHEN the user pinches a text screen other than Settings, only that kind's text shall resize, and the size shall be remembered.
- WHEN the user double-taps a diff line, the file view shall open read-only at that line, and ‹ back shall return to the diff.

## Implementation Notes

- Scales: `app/utils/textScale.ts` (pure: kinds, keys, vars, clamp/step/load/save) and `app/composables/useTextScale.ts` (`useTextScale(kind)`); the chat-only pair is removed, `omnod.chatScale` kept.
- Pinch: pure `PinchTracker` in `app/utils/pinch.ts`; `usePinch(target, kind, { anchor, scroller, keepPlace, changed })` binds capture-phase pointer listeners and keeps the anchor under the pinch centre in place. Used by ChatStream, FileView and DiffView (on the code host, scroller = CodeMirror's scrollDOM, `requestMeasure()` on every size change), the three sheets, SessionList (not its inline form, which the chat zooms) and ProjectPicker.
- Lists: `.list-zoom` sets `--lu: calc(1rem * var(--list-scale))` and font-size; the list rules' rem sizes became `calc(N * var(--lu, 1rem))`, so the same rules outside a list (diff head, Settings, header) stay at 1rem. Settings is `.picker` without `.list-zoom`.
- Code: `codeTheme` font-size `calc(0.875rem * var(--code-scale, 1))`.
- Double tap: pure `DoubleTap` in `app/utils/doubleTap.ts` (10 px slop, 300 ms, 24 px between taps; a scroll, cancel or second finger spoils it). DiffView maps the tap target to a doc line (`.cm-deletedChunk` → `posAtDOM` = the line its removal sits before; `.cm-line` → its line; else `posAtCoords`) and emits `open(path, line)`; nothing for a deleted file. `app.vue` `openFile` pushes the file over a diff layer (and stops edit mode for that file's draft), so ‹ back returns to the diff.
- Browser zoom: already blocked (`html, .shell { touch-action: pan-x pan-y }`, viewport `maximum-scale=1`).
- N1 (then = now): server `sameAsNow` in `readThenDiff` compares the moment's ids with the index entry and `hash-object --path --stdin` (no -w) of the working file; equal → `current: true`. The phone keeps it on the diff, DiffView emits `current`, app.vue's `openCurrentDiff` replaces the then layer (history entry replaced).
- Extra (coordinator): ChatStream un-pins only when the reader scrolls up (scrollTop decreased by > 2 px, not during a pinch); within 48 px of the end re-pins.

- Review fixes: a then-diff's tapped line is sent with the moment's text and mapped into today's file (`mapLine`, utils/editor.ts) once it loads; only a tap on a line itself counts (no coordinate guess); taps capped at 250 ms, window from the first tap's start; code pinch anchors on `.cm-line` only; the chat's inline session list follows `--chat-scale`; the diff's scroll and change in view come back after ‹ back from a double-tapped file (once); `sameAsNow` is false for an unresolvable root.

## Plan Change Log

- 2026-12-12: N1 added (then = now opens the live diff); ChatStream follow-the-end fix added on request.

## Review Triage Log

**Pass 1 (quick lens):** high 0, medium 2, low 5, false 0, maybe-false 0.

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | In a "then" diff the tapped line number is from that moment's text but opens today's file | medium | patch | Map the line through the moment's working text → the current text (CodeMirror merge `diff`) once the file arrives; a line since removed lands on the nearest surviving line |
| 2 | A double tap on blank space or the gutter opens the nearest line | low | patch | `posAtCoords(coords, false)`; null → nothing |
| 3 | Long press + tap counts as a double tap; window measured from the first tap's up | low | patch | Each tap at most ~250 ms; window from the first tap's down |
| 4 | Pinch keep-place drifts when the centre is over line numbers | low | patch | Anchor on `.cm-line` only, not gutter elements |
| 5 | The inline "Earlier sessions" list in chat follows no size | low | patch | Inside the chat it follows the chat size |
| 6 | ‹ back from the double-tapped file rebuilds the diff at the top | medium | patch | Remember the diff's scroll and change in view per path; restore on return |
| 7 | `sameAsNow` can call a deleted moment current when the root can't be resolved | low | patch | Unresolvable root → not the same |

## Verification

**Commands:**
- `npx vitest run test/textScale.test.ts test/components/DiffView.test.ts` (plus any new test files) -- expected: pass
- `npm run build` -- expected: success

**Manual checks (if no CLI):**
- Headless Chromium (CDP) with touch emulation: pinch on a diff and on the Search sheet (Input.dispatchTouchEvent), check the vars; double-tap a diff line, land in the file view at that line; ‹ back.
