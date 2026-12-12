---
title: 'Tap a tool step to see the whole call and its output'
type: feature
ticket: ''
created: '2026-12-12'
status: done
baseline_revision: '71b37e60fc7bf594735bb95167e7a830a220c45d'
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

**Problem:** A tool step in chat (e.g. a multi-line Bash command) shows only its first line; the user cannot see the whole command or what it printed.

**Approach:** Tool steps keep the call's full input and, when it arrives, its output. Tapping a step expands it in place to show both; tapping again folds it. Success: tap a multi-line Bash step, see every line of the command and its output.

## Boundaries & Constraints

**Always:**
- Decision (the user, 2026-12-12): tapping a tool step shows the whole command (or the tool's full input) and its output.
- Folded is the default and looks exactly as today (one line).
- Decision (the user, 2026-12-12): the folded step stays compact; its tap area is under DESIGN.md's 44 px floor, accepted as an exception for this reading line.
- Expanded: the input (for Bash the command, as text; for other tools their input fields, readable, not raw JSON where a field is plain text, e.g. Edit's path, old and new text), then the output, both monospace, wrapped, never scrolling the page sideways; long output is cut at about 200 lines / 20 KB with "Output cut" said.
- Output is the `tool_result` matching the call's `tool_use` id (text blocks only; images as "[image]"); an error result is marked as an error. A step whose result has not come yet says "Running…"; one that never got one says nothing more.
- Kept in the saved chat (the transcript, mode 0600, on this machine only) with the same caps; older transcripts without details still load and show folded-only steps.
- The chat's text size applies (`--chat-scale`).

**Never:** Showing tool details in permission cards (unchanged); syntax colours for output; copying or re-running commands (later, if wanted).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| T1 | Multi-line Bash | a 5-line command with output | folded: first line; tap: all 5 lines and the output | — |
| T2 | Huge output | 10,000 lines of output | first ~200 lines, "Output cut" | — |
| T3 | Error result | `is_error: true` | output shown, marked as an error | — |
| T4 | Still running | no result yet | expanded shows the input and "Running…"; output appears when it comes | — |
| T5 | Old transcript | steps without details | load fine; tapping does nothing | — |
| T6 | Edit tool | Edit with old/new strings | path, then old and new text | — |

</frozen-after-approval>

## Code Map

- `server/utils/normalize.ts` -- `case 'assistant'` emits `{type:'tool', id, name, step}` from `tool_use` (line ~101); add the input (capped). Add a `case 'user'` (stream-json echoes `tool_result` blocks in `user` messages, keyed by `tool_use_id`) → `{type:'tool_result', id, text, isError}`. `stepText` makes today's one-line text; keep it.
- `server/utils/session.ts` -- `Item` (line ~71): extend `step` with optional `tool?: { name, input: string, output?: string, error?: true, cut?: true }`; the `case 'tool'` handler (~line 638) pushes the step; on `tool_result` find the step by tool id and emit a new wire update (e.g. `{t:'step_out', id, output, error?, cut?}`); `restoreItems` vets the new fields.
- `server/utils/store.ts` -- transcript save; cap sizes (`capItem` in sessions.ts ~line 96 caps text fields — extend to the new ones).
- `app/composables/useOmnod.ts` -- the `Item` mirror and wire handling; apply `step_out`.
- `app/components/ChatItem.vue` line ~36 -- the step row; make tool steps a button (aria-expanded) that unfolds the details.
- `test/fake-claude.mjs` -- can emit tool_use / tool_result to drive tests.

## Tasks & Acceptance

**Execution:**
- [x] `server/utils/normalize.ts` -- tool input text per tool (Bash command; Edit/Write path + texts; others: readable key: value lines), capped; `tool_result` events.
- [x] `server/utils/session.ts`, `server/utils/sessions.ts` -- step details, the output update, restore and caps.
- [x] `app/composables/useOmnod.ts`, `app/components/ChatItem.vue`, `app/assets/omnod.css` -- expandable step.
- [x] Tests: normalize (Bash, Edit, error, image, cap), session (result lands on its step, old transcript), ChatItem (fold/unfold, Running…).
- [x] `EXPERIENCE.md` -- Chat: tool steps unfold.

**Acceptance Criteria:**
- WHEN the user taps a tool step, the chat shall show its whole input and its output, and fold it again on a second tap.

## Implementation Notes

- Wire: `{t:'step_out', id, output?, error?, cut?}`; without `output` it only ends "Running…" (sent for steps still awaiting a result when a turn ends or the agent exits). `running` is never saved.
- Caps: `capToolText` in normalize.ts (200 lines, then 20,000 UTF-8 bytes, cut at a code point); a capped input ends in a `…` line. `vetStepTool` re-caps on save (`capItem`) and on restore.
- The fake agent gained `bash`, `bash-error` and `bash-never` scripts (`FAKE_CLAUDE_TOOL_MS` sets the delay before the result).
- The folded step's hit area reaches into the 4 px gaps above and below it (no visual change); it stays under 44 px, as the plan requires the folded line to look as today.
- DESIGN.md's Tool step line also names the unfolded blocks.

## Plan Change Log

## Review Triage Log

**Pass 1 (quick lens):** high 0, medium 1, low 4, false 0, maybe-false 0.

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | Folded step's tap area ~25 px, under the 44 px floor | low | intent_gap → resolved | Asked the user: keep compact (decision recorded in Always) |
| 2 | "20 KB" cap counts UTF-16 units; slice can split a surrogate | low | patch | Cap by UTF-8 bytes on a code-point boundary |
| 3 | Nested fields (TodoWrite todos, questions) unfold as raw JSON | medium | patch | Indented readable lines |
| 4 | `aria-label` on `<pre>` is ignored | low | patch | Visually-hidden labels |
| 5 | No test for `step_out` on the phone | low | patch | useOmnod test |

## Verification

**Commands:**
- `npx vitest run test/normalize.test.ts test/session.test.ts` plus the new ChatItem test -- expected: pass
- `npm run build` -- expected: success

**Manual checks (if no CLI):**
- Headless Chromium (CDP) on a throwaway server with the fake agent: a multi-line Bash step folds and unfolds with its output.
