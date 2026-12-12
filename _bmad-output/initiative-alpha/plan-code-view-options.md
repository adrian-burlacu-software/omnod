---
title: 'Code view options: wrap, line numbers, shades'
type: feature
ticket: ''
created: '2026-12-12'
status: done
baseline_revision: '02b16e8bfb87c93712d044ff311da2b5d3a4077e'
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

**Problem:** The two code screens (file view, diff) always wrap and show no line numbers, and long files are hard to follow line by line on the phone.

**Approach:** Alternating lines are always faintly shaded in both views (no setting). Two switches in ☰ Settings — Wrap lines and Line numbers — Wrap on and Line numbers off by default, remembered on the phone, applied live to both the file view and the diff. Success: flipping a switch changes an open file view and an open diff at once, and the choice survives a reload.

## Boundaries & Constraints

**Always:**
- Decision (the user, 2026-12-12): both the file view and the diff; the two switches live in ☰ Settings, nothing added to the screens' headers; Wrap lines on by default.
- Decision (the user, 2026-12-12): Line numbers are off by default.
- Decision (the user, 2026-12-12): line shades are always on; there is no setting for them.
- Shades are subtle: a low tint from DESIGN.md's neutral roles (e.g. `ink-strong` or `surface-raised`), never `status-*` or `accent`. In the diff, added/removed line colours and the search hit-line mark win over the shade.
- Wrap off lets a long line scroll sideways inside the code area only; the page itself never scrolls sideways.
- Line numbers in the diff count the working file's lines (CodeMirror's default in the unified view); removed lines have none.
- Applied without rebuilding the editor (compartments), so the reader's place stays.

**Never:** changing how ☰ Settings opens (it replaces the screen; the user, 2026-12-12: "it's fine, don't change"); Settings on the server; per-file or per-screen settings; new header buttons; changing the diff's chunk colours, the nod bar, or the hit-line mark.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| R1 | Defaults | first visit, nothing stored | wrap on, numbers off, shades in both views | No error expected |
| R2 | Flip, then reopen | file view open, ☰ Settings (it replaces the screen), turn Line numbers on, reopen the file | numbers shown (Settings closing the file is accepted: the user, 2026-12-12) | — |
| R3 | Remembered | turn Wrap off, reload | still off | storage unavailable: defaults, no error |
| R4 | Wrap off | a 300-character line | the code area scrolls sideways; header and page do not | — |
| R5 | Diff colours | a diff with added and removed lines | added/removed tints unchanged; shades only on unchanged lines | — |
| R6 | Hit line | a search hit opened | the marked line shows its mark, not the shade | — |

</frozen-after-approval>

## Code Map

- `app/utils/editor.ts` -- `readOnlyCode()` hard-codes `EditorView.lineWrapping` and `overflowX: 'hidden'`; `codeTheme`; `markedLine` (the hit-line mark, `.cm-hit-line`). Add the three options here as one helper, e.g. `viewOptions(opts)` returning extensions, plus a zebra `ViewPlugin` (decorate visible lines by line number parity; a wrapped line is one stripe).
- `app/components/FileView.vue` -- builds its `EditorView` in `render()` with a `lang` Compartment; add an options Compartment and reconfigure on change.
- `app/components/DiffView.vue` -- `readOnlyCode(...)` + `unifiedMergeView({ gutter: true, ... })`; changed lines carry CodeMirror merge classes (`cm-changedLine`, `cm-deletedChunk`); keep the shade off those. Same Compartment approach.
- `app/components/SettingsScreen.vue` -- existing switch rows (`label.setting`, `input role="switch"`); add two alike under a small "Code" group.
- `app/composables/useOmnod.ts` lines ~97–104 -- the localStorage load/save pattern (try/catch, JSON); a small `useCodeView()` composable (new file `app/composables/useCodeView.ts`) following `useChatScale` is fine.
- Tests: `test/components/FileView.test.ts` (happy-dom) exists to extend.

## Tasks & Acceptance

**Execution:**
- [x] `app/composables/useCodeView.ts` -- reactive `{ wrap, numbers }`, defaults wrap on and numbers off, saved to localStorage `omnod.codeView`.
- [x] `app/utils/editor.ts` -- `codeViewOptions(opts)`: wrap (lineWrapping + overflowX hidden) or not (overflowX auto), `lineNumbers()` or not; the zebra plugin always (in `readOnlyCode`); drop the hard-coded wrapping from `readOnlyCode`.
- [x] `app/components/FileView.vue`, `app/components/DiffView.vue` -- an options Compartment, reconfigured when `useCodeView` changes.
- [x] `app/components/SettingsScreen.vue` -- the two switches.
- [x] `test/components/FileView.test.ts`, `test/codeView.test.ts` -- defaults, remembered, live reconfigure (gutter and stripe classes appear/disappear without a new EditorView).
- [x] `EXPERIENCE.md` -- Settings: the two code switches; File view and Diff rows: wrap and numbers are settings, alternate lines shaded.

**Acceptance Criteria:**
- WHEN the user flips either switch, every file view and diff shown afterwards shall use it; an editor already built changes in place (compartments) without a rebuild.

## Implementation Notes

- Defaults follow the renegotiated intent: Wrap on, Line numbers off (`CODE_VIEW_DEFAULTS` in `useCodeView.ts`; a stored value only turns numbers on when it is exactly `true`).
- The shade is `.cm-line.cm-zebra:not(.cm-changedLine):not(.cm-hit-line)` at a 4% `ink-strong` tint; the class can sit on a changed or hit line, but the rule skips it there, so their colours win.
- DiffView's removed lines no longer set `white-space`/`overflow-wrap` themselves: they inherit from the content, so they wrap with Wrap on and scroll sideways with it off.
- Opening ☰ Settings replaces the stack (app.vue `navigate([{ k: 'settings' }])`), so an open file view or diff is closed while Settings shows and ‹ back returns to chat; reopening it shows the new setting but not the old scroll place. The compartments keep the place for any open view; making Settings open over the screen is a navigation change outside this plan.

## Plan Change Log

## Review Triage Log

**Pass 1 (quick lens):** high 0, medium 2, low 4, false 0, maybe-false 1.

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | R2 and the AC unmet: ☰ Settings replaces the screen, so no editor is open while a switch flips | medium | intent_gap | Asked the user; they kept the navigation ("it's fine, don't change"). R2 and the AC renegotiated in the frozen block |
| 2 | EXPERIENCE.md claims the switch changes an open view in place | low | patch | Reworded: applies to every view opened afterwards; Settings closes the screen, accepted |
| 3 | Wrap off: a long removed line may run past its red band | maybe-false | patch | Cheap guard: deleted chunk `min-width:100%; width:max-content` with Wrap off; checked in headless Chromium |
| 4 | Shade test only checks classes; duplicate `setNumbers(false)`; Wrap never flipped in the diff | low | patch | Tests split; shade rule selector exported as `ZEBRA_RULE` and asserted |
| 5 | Shared setting and localStorage leak between tests | low | patch | Reset before and after each test |
| 6 | No R6 test (hit line over the shade) | low | patch | Added in FileView.test.ts |

User-found during review: Settings rows squeezed and overflowed once the page grew taller than the screen (`.picker > * { flex-shrink: 0 }`); open files listed under Search in ☰ (Search moved below them).

## Verification

**Commands:**
- `npx vitest run test/components/FileView.test.ts test/codeView.test.ts` -- expected: pass
- `npm run build` -- expected: success

**Manual checks (if no CLI):**
- Headless Chromium (CDP) on a throwaway server: a file and a diff with numbers and shades; Settings switches flip them; wrap off scrolls the code sideways only.
