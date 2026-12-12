---
title: 'Fix by hand'
type: feature
ticket: '3'
created: '2026-12-12'
status: done
baseline_revision: 'd34f5a4b09b0758331938e8c7d5a5725365cc146'
route: full
route_source: auto
risk: high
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

**Traces:** E03-REQ-06, E03-REQ-07, E03-REQ-08, INV-4, INV-7, OKR-1

**Problem:** The file view is read-only, so a one-line fix means asking the agent or leaving Omnod.

**Approach:** The file view becomes editable; Save writes the working file only if it is still what the user started from; otherwise the save is refused and both versions are shown. The agent hears about hand edits per the story's decision.

## Boundaries & Constraints

**Always:**
- INV-4 — No overwrites: a save is checked against the file the user started editing from, re-hashed right before the write; if it changed (agent, tool, anything), the save is refused and neither version is lost.
- INV-7 — Nothing hidden: Changes still shows every change the user did not make; a hand edit that could not be staged stays in Changes, tagged "yours".
- Saving writes the working file (atomic temp + rename, mode kept, through an in-project link to its real file), then stages only the user's own edit (decision below).
- The file's line endings (LF or CRLF) and final newline survive a save; text only (binary and too-large files stay read-only).
- Only files inside the open project; paths vetted like `read`.
- Unsaved edits are never dropped silently: they stay while Omnod is open (the tab is marked), and leaving the page with unsaved edits asks first.
- While the user edits, a change to the file on disk is not poured into the editor; a notice says the file changed and that Save will show both versions.
- Decision (the user, 2026-12-12, from the story): the agent hears about hand edits only while it is working: once the user's saves have been quiet for about 10 s mid-turn, Omnod sends a short note naming the edited files; if the agent is idle, the note waits and goes with the user's next message. Never starts a turn by itself.
- Hand-edit saves make no change card in chat (chat cards are the agent's edits).
- Decision (the user, 2026-12-12, renegotiates E03-REQ-07 and the story's "never the index"): saving auto-accepts the user's own edit. Only that edit is staged: new index text = the index text with the user's change (working-before-save → saved text) applied, by `git merge-file` (index as ours, working-before-save as base, saved text as theirs). Clean → write that blob to the index (`hash-object -w --path` + `update-index --cacheinfo`, as nods do), so Claude's unreviewed changes in the same file stay in Changes. Not clean (the user's edit overlaps unstaged agent lines), not a git project, or a file git does not track and the user created no index entry for → nothing staged; the file stays in Changes tagged "yours" until it is nodded or changes again. An untracked file the user edits: the whole saved file is staged only if it was already wholly accepted (`git add` would be the user's own nod) — otherwise left, tagged "yours". No commits ever.
- Decision (the user, 2026-12-12): files open read-only as now; a ✎ button in the file header starts editing; while editing the header shows Save (and ✕ to stop editing, which keeps the draft unless the user discards it). Scrolling never opens the keyboard.
- Decision (the user, 2026-12-12): a successful Save leaves edit mode by itself (read-only again, ✎ back, keyboard closed); a refused save does not.
- Decision (the user, 2026-12-12): when a save is refused, a screen shows the disk's (Claude's) version against the user's as a diff, with three buttons: **Keep mine** (writes the user's text over the disk version, on purpose — itself checked against the version shown, so a further change refuses again), **Take Claude's** (drops the user's draft), **Back to editing** (the draft stays; the base becomes the version shown, so the next Save is checked against it). Nothing is lost until the user picks.
- Decision (the user, 2026-12-12): the builder may run one short real Claude Code turn in a throwaway folder to see how a `user` message sent mid-turn behaves (one result or two; whether the busy count stays right), then builds to what it saw.

**Never:** Staging or committing; auto-merging the two versions; editing in the diff view; creating, renaming or deleting files (later); story 3.3 adds no find/replace.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-06 | Edit and save | change a line, Save | file on disk has the edit; mode, EOL and final newline unchanged | No error expected |
| E03-REQ-06 | CRLF file | edit a CRLF file, Save | still CRLF throughout | — |
| E03-REQ-07 | Own edit accepted | clean file (working = index), edit, save | disk and index both hold the edit; the file is not in Changes; no chat card | — |
| E03-REQ-07 | Beside agent edits | file with unstaged agent changes, user edits another part, save | only the user's lines staged; Changes still shows the agent's, not the user's | — |
| E03-REQ-07 | Overlap | the user edits lines the agent changed (unstaged) | written, not staged; in Changes tagged "yours" | — |
| E03-REQ-07 | No git | project folder without git | written; nothing staged | — |
| E03-REQ-08 / INV-4 | Agent wrote meanwhile | open, agent writes, user saves | save refused; both versions shown; disk keeps the agent's; the user's text kept | — |
| INV-4 | File deleted meanwhile | agent deletes it, user saves | refused as changed; user's text kept | — |
| E03-REQ-06 | Outside / binary | `../x`, a link out, a binary file | not editable; a crafted save is refused | "Outside the project" / read-only |
| INV-4 | Unsaved, leave | edit, ‹ back or switch tab | edits kept, tab marked; page unload asks | — |
| Decision | Note mid-turn | agent busy, two saves 3 s apart, 10 s quiet | one note naming both files reaches the agent | agent ends first: note waits |
| Decision | Note idle | agent idle, save | no turn starts; the next message carries the note | — |

</frozen-after-approval>

## Code Map

- `server/utils/tree.ts` -- `readProjectFile` / `ReadMessage` / `FileWatcher` (resends on size+mtime change). Add `hash` (of the bytes) and `eol` to `ReadMessage` so the phone knows its base.
- `server/utils/nod.ts:148` `atomicWrite(full, bytes, mode)` -- reuse (move to `git.ts` or a shared util) for `saveFile(root, rel, baseHash, text)`; re-hash right before writing, like nod's stale check.
- `server/utils/changes.ts` `hold`/`release` (line ~428) -- wrap the save so the poll lists it but never as `fresh` (no chat card). `readWorking` -- 512 KB / NUL limits.
- `server/routes/_ws.ts` -- `save {path, base, text, rid}` → `{t:'save', rid, ok, conflict?: {text, hash} | deleted?, message?}`; always reply (phone waits, 20 s timeout like nods).
- `server/utils/session.ts` `prompt()` (line ~469) -- user content blocks; add a pending hand-edit note: on save, record the path; if `busy`, (re)start a 10 s timer then send the note as a `user` message; if idle, prepend the note as a text block to the next `prompt()` content and show it in chat as a quiet line. `turns` counting assumes one `result` per sent user message — check against the real CLI (decision above).
- `app/components/FileView.vue` + `app/utils/editor.ts` -- `readOnlyCode` / compartments (wrap, numbers); add an editable mode via a Compartment (`EditorState.readOnly`, `EditorView.editable`, history, basic keymap).
- `app/components/DiffView.vue` / `@codemirror/merge` `unifiedMergeView` -- reuse for the both-versions screen (disk version as original, the user's text as the doc).
- `app/composables/useOmnod.ts` -- open files / tabs (`openFiles`); add per-file drafts `{base, eol, text}`.
- `app/components/FileTabs.vue` -- mark a tab with unsaved edits.

## Tasks & Acceptance

**Execution:**
- [x] `server/utils/save.ts` (new) + `tree.ts` -- `hash`/`eol` in reads; `saveFile` with the stale check, EOL restore, atomic write, hold/release.
- [x] `server/routes/_ws.ts` -- the `save` message.
- [x] `server/utils/session.ts`, `server/utils/sessions.ts` -- the hand-edit note per the decision.
- [x] `app/utils/editor.ts`, `app/components/FileView.vue`, `app/components/FileTabs.vue` -- edit mode per the ✎ decision, Save, the changed-on-disk notice, the marked tab.
- [x] `app/components/SaveConflict.vue` (new) -- both versions per the decision.
- [x] `app/composables/useOmnod.ts` -- drafts, `save()`, `beforeunload` guard.
- [x] Tests: `test/save.test.ts` (matrix server rows), `test/session.test.ts` (note timing with fake timers, fake-claude), `test/components/FileView.test.ts` (edit, save, conflict).
- [x] `EXPERIENCE.md` -- File view row: editing, Save, the conflict screen, the note to the agent.

**Acceptance Criteria:**
- E03-REQ-06: WHEN the user edits and saves, Omnod shall write the working file.
- E03-REQ-07: WHEN the user saves a hand edit, Omnod shall stage only that edit, or, when it cannot be separated, show it in Changes tagged "yours".
- E03-REQ-08: IF the file changed after the user started editing, THEN Omnod shall refuse the save and show both versions without discarding either.

## Implementation Notes

- Real CLI check (Claude Code 2.1.346, haiku, throwaway folder): a `user` message sent 5 s into a turn running `sleep 12` joined that turn; the agent mentioned the note in its reply and the turn ended with **one** `result` (num_turns 2). So the mid-turn note is sent without counting a turn (`turns` unchanged), and the busy count stays right. A note sent in the instant a turn ends could still start a turn of its own; not seen, not guarded beyond checking `busy` right before sending.
- Same check shows an existing risk outside this story: `prompt()` while busy counts a second turn, but the CLI folds it into the running one (one result), so busy would stay on. The phone cannot send while busy (Send becomes Stop), so it is not reachable today.
- `atomicWrite` and the write queue moved from `nod.ts` to `save.ts` (`serialWrite`): nods and saves share one queue. `OUTSIDE` moved to `git.ts` (tree.ts and save.ts both use it).
- The read's `hash` is sha1 of the bytes, sent only for text that round-trips as UTF-8 (else no ✎). A save re-reads the file twice (check, then right before the rename). Keep mine over a deletion uses base `none` and writes the file back only while it is still gone.
- Staging: `git merge-file` (without `-p`, so the result bytes come back exactly) with index as ours, working-before-save as base, saved as theirs; a clean result goes in with `hash-object -w --path` + `update-index --cacheinfo`, after checking the index entry did not move. The "yours" tag lives in `ChangeWatcher` (path to the signature of the save's poll) and goes when the file changes again unheld, leaves the list, a nod succeeds, or the project changes.
- Added `@codemirror/commands` (history, default keymap) for the edit mode.
- A tab with unsaved edits closes only on a second ✕ within 8 s, which discards the draft.

## Plan Change Log

## Review Triage Log

**Pass 1 (quick lens):** high 1, medium 2, low 5, false 0, maybe-false 0; 2 rejected.

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | Switching project (or a `hello` naming another project) wipes all drafts, unsaved ones included, without asking | high | patch | `hello` sets `drafts = {}`; `pick()` unguarded. Breaks "never dropped silently". Key drafts by project and never wipe them; switching with unsaved edits asks first |
| 2 | Conflict with a too-big or binary disk file: Keep mine loops (`base: 'too-big'`) or is refused as read-only; Back to editing then refuses every save | medium | patch | Conflict carries the real hash of the disk bytes; Keep mine checks only that hash, not editability |
| 3 | Mixed LF/CRLF or a bare CR: a save rewrites every line ending | medium | patch | `eolOf` majority + `encodeText` rewrite. Such files open read-only ("Mixed line endings: read-only here") |
| 4 | With autocrlf / text-eol attributes / LFS a clean edit lands as "yours" instead of staged | low | reject | Safe fallback (user nods it); rare on this Linux setup; separating through filters adds real complexity |
| 5 | A no-op save still tells the agent | low | patch | `saveNow` returns ok without writing; report `changed:false` and skip the note |
| 6 | "told Claude" line pushed before the send can fail | low | patch | Push after a successful send |
| 7 | Undo history lost when editing stops or after a conflict | low | patch | Keep `history()` outside the mode compartment |
| 8 | A save reply after the 20 s timeout leaves `base` stale; next save shows a false conflict | low | reject | Needs a save slower than 20 s; INV-4 holds; fix adds state |

## Design Notes

- **Base hash, not mtime.** The phone saves against the hash of the bytes it started from; the server re-hashes right before the rename. A same-second agent write with the same size is still caught.
- **Own saves are held**, like nods: the poll lists them (Changes, INV-7) but not as fresh, so no chat card and no "live" dot.

## Verification

**Commands:**
- `npx vitest run test/save.test.ts test/session.test.ts test/components/FileView.test.ts` -- expected: pass
- `npm run build` -- expected: success

**Manual checks (if no CLI):**
- Headless Chromium (CDP): edit, save, see it in Changes; write the file from the shell mid-edit, save, see both versions.
