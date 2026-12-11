---
title: 'Change at that moment'
type: feature
ticket: '4'
created: '2026-12-11'
status: done
baseline_revision: 'b2f44391ad00b6da368dbdb31b38a1283b5aa0e1'
route: full
route_source: auto
risk: medium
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

**Traces:** E02-REQ-13, INV-7, OKR-1

**Problem:** Tapping a change card opens the file's diff as it is now. After the change is accepted or committed, that diff is empty, so the card's `+n −n` points at nothing.

**Approach:**
- When a card's counts freeze, Omnod also writes that moment's staged text and working text into git's object store with `hash-object -w`, and the card keeps both object ids.
- Tapping a frozen card shows that pair as a read-only "then" diff.
- A pruned object reads "This version is no longer available".
- Cards without ids, made before this story, open the current diff as before.

## Boundaries & Constraints

**Always:**
- INV-7: the then-diff is exactly what the card counted. The ids are taken from the same poll whose counts are frozen.
- Only objects are written to `.git`: no refs, no index change, no working-tree change.
- Object ids are vetted (40 or 64 hex characters) before any git call. They are read only with `git cat-file blob <id>` in the card's own project.
- The limits are the same as for diffs: 512 KB, NUL means binary. A new file has no staged id (empty text); a deleted file has no working id.

**Never:**
- Nod controls on a then-diff. It's history. When the file has a live change now, a "Current diff" button opens the live diff, which has the nod bar.
- Keeping copies in Omnod's own state folder.
- Snapshots in a project that isn't a git repository. Those cards keep opening the current file's diff.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-13 | After commit | A turn edits `a.ts` (+3 −1); the user commits; then taps the card | The then-diff shows that +3 −1; the header reads "As it was then" | — |
| E02-REQ-13 | Later edits | `a.ts` changed again since | The card still shows its own moment, and a "Current diff" button opens the live one | — |
| E02-REQ-13 | New file | The card is for a file created that turn | All of its lines show as added | — |
| E02-REQ-13 | Pruned | The working object no longer exists | "This version is no longer available" | No error card |
| E02-REQ-13 | Old card | A card without ids | The current diff, as before | — |
| INV-7 | Repo untouched | Any freeze | `git status`, the index and refs are unchanged; only new objects exist | — |
| E02-REQ-13 | Restore | Restart Omnod, then tap a frozen card | The same then-diff (the ids are saved in the transcript) | — |

</frozen-after-approval>

## Code Map

- `server/utils/session.ts`:
  - `freezeSoon` (around line 361) awaits `settle`, then calls `freezeChanges(ids)`.
  - The freeze item fields are `add`, `del`, `binary`, `added`, and the wire message `freeze` carries them.
  - `noteChange` covers the between-turns path: a card is frozen at once there.
  - `restoreItems` vets every field.
- `server/utils/sessions.ts` -- `s.settle` and `s.countsFor` are wired here; add `s.snapshotFor(path)` alongside them.
- `server/utils/git.ts`:
  - `indexEntry(root, rel)` gives the staged oid with no new write;
  - `gitWrite` takes stdin;
  - `gitBuffer` reads raw bytes.
- `server/utils/changes.ts` -- `readDiff` builds the `diff` message and applies the size and binary limits; `subscribe` and `diff_close` handle the live diff.
- `server/routes/_ws.ts` `case 'diff'` -- add an optional `at: {staged?, working?}` for a one-off then-diff (no subscription).
- `app/components/DiffView.vue` / `NodBar.vue` -- hide the nod bar for a then-diff. Add the "As it was then" header and a "Current diff" button.
- `app/components/ChatItem.vue` and `app/app.vue` `openDiff(path)` -- the card passes its ids.

## Tasks & Acceptance

**Execution:**
- [x] `server/utils/sessions.ts`, `session.ts` -- `snapshotFor(path)`:
  - the staged oid comes from `indexEntry` (none means untracked);
  - the working oid comes from `git hash-object -w --path=<p> --stdin` over the bytes the freeze poll saw; skipped for a deleted, binary or over-512-KB file;
  - the freeze stores `{ staged?, working? }` on the item and in the `freeze` message, for turn-end freezes and for between-turn cards;
  - `restoreItems` keeps vetted ids.
  - E02-REQ-13
- [x] `server/utils/changes.ts`, `_ws.ts` -- `diff` with `at`: read both blobs with `cat-file`. A missing object gets a note: "This version is no longer available".
- [x] `ChatItem.vue`, `app.vue`, `useOmnod.ts`, `DiffView.vue` -- the card opens the then-diff when it has ids; "As it was then"; no nod bar; a "Current diff" button when the path is in the Changes list now.
- [x] `test/snapshot.test.ts` (temp repos: every matrix row, including repo untouched and pruned via deleting the loose object) and a component test that the then-view has no nod bar.
- [x] `EXPERIENCE.md` -- the change card opens the diff of its moment.

**Acceptance Criteria:**
- E02-REQ-13: WHEN the user taps a frozen change card after its change was committed, the phone shall show the diff its counts describe.

## Implementation Notes

- Ids are `at: { staged?, working? }` on the change item and the `freeze` message; the shared vetting (`isOid`, `vetSnapshot`) lives in `git.ts` so `session.ts` does not import the watcher.
- The freeze no longer waits on snapshots: counts freeze right after the settle poll as before; `ChangeWatcher.snapshotsOf` then snapshots the cards frozen with the list's counts (one `git check-attr filter` call, three files at a time) and a second `freeze` update carries the ids. Between-turn cards use the same path.
- INV-7: a snapshot is kept only when its own counts (blob-to-blob `git diff --numstat`, or line counts for a new or deleted file) equal the card's frozen counts; otherwise no ids. A mismatch may leave one unreferenced loose object (git gc prunes it).
- Paths with a `filter` attribute (git-lfs and the like) get no snapshot, so `hash-object --path` never runs an external clean filter.
- Live cards are snapshotted while their turn runs: the watcher emits `stable` with the files unchanged since the previous poll, and `ClaudeSession.seeStable` snapshots a live card's file once per settled signature (same filter and count checks) and keeps the latest good one with its poll's counts. A file that leaves the list before the turn ends (committed, accepted, reverted) freezes with that snapshot's counts and ids.
- A file no longer listed at the freeze and never snapshotted live, a binary or too-large one, a link, a submodule or an unmerged entry gets no ids: its card opens the current diff as before.
- Change cards are now one per file per turn (was one per session): a live card takes the turn's counts; a card made between turns stands until a turn runs.
- The then-diff reply echoes `at` and the phone shows it only for the moment it asked for; a project switch closes an open then-diff.
- The then-diff is sent once with `then: true` and no hashes; the phone accepts a `diff` only when its then-ness matches what it asked for, and asking for a then-diff drops the peer's live subscription.

## Plan Change Log

## Review Triage Log

### Pass 1 (quick), 2026-12-11

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | The staged id is read after the poll, so the then-diff can disagree with the counts (INV-7) | medium | patch | The poll's sig has no index part; counts are now compared with the snapshot's own diff, and there are no ids on a mismatch |
| 2 | A late then-diff reply can show the wrong moment | low | patch | `at` is not echoed; `sameMoment` is unused |
| 3 | Freezing waits on snapshots one file at a time; the next turn's edits can land on the old card | medium | patch | Freeze counts at once; ids follow asynchronously |
| 4 | `hash-object --path` runs clean filters (LFS) | medium | patch | No snapshot for paths with a filter attribute |
| 5 | A then-diff is re-requested in another project after a switch | low | patch | `diffAt` survives the hello; close it on a project change |
| 6 | One card per file per session: later turns land on an old card | medium | patch | Found by the user; `noteChange` matched any card since `ownFrom`. Now one card per file per turn |
| 7 | A file committed within the same turn froze with no snapshot, so its card opened an empty diff | medium | patch | Found by the user in real use; snapshots are now taken while live, once the file is stable for a poll |
| 8 | Tapping a card with ids did nothing: `history.pushState` threw DataCloneError on the reactive `at` | high | patch | Found by the user; reproduced in headless Chromium against the live app. History entries are now plain JSON copies; verified by tapping the real card |

## Design Notes

- **Same bytes as the counts.** The freeze already polls once (`settle`) before reading counts. The snapshot must hash the same working bytes, so hash right after that poll and accept a tiny race. If the file changed between the poll and the hash, the counts and the then-diff could differ slightly. Re-checking size and mtime and redoing the poll once is enough.
- **The between-turns path** (`noteChange` freezing at once) takes its snapshot the same way, asynchronously, and sends a `freeze` update when the ids are ready.
