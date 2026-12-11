---
title: 'Nod'
type: feature
ticket: '2'
created: '2026-12-11'
status: done
baseline_revision: 'af09f9b874142cc5623bd33939f6366d42de894d'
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

**Traces:** E02-REQ-05, E02-REQ-06, E02-REQ-07, E02-REQ-08, E02-REQ-09, E02-REQ-10, INV-3, INV-4, OKR-1

**Problem:** The phone shows every change, but the user still needs a terminal to keep or throw one away.

**Approach:** The diff screen gets the nod controls:
- **Top:** accept and reject for the whole file.
- **Beside them:** next change, with accept and reject for the change in view.

Accepting stages the change in git; rejecting puts the staged copy back in the working file. The phone says which texts it saw, and the server refuses when the file has moved on since.

## Boundaries & Constraints

**Always:**
- INV-3: a rejected change is gone from the working file. A rejected new file is deleted.
- INV-4: never overwrite what the user didn't see. Every nod carries hashes of the staged and working texts the phone showed. If either differs now, the server refuses, and the phone refreshes the diff (E02-REQ-10).
- A per-change nod touches only that change. Other changes in the file stay as they are, byte for byte.
- Git writes are limited to the index (stage). Never commit, reset `HEAD`, change branches or touch a remote.
- No shell; paths stay inside the project; loopback only.

**Never:**
- A list of changes. The user chose next change instead (2026-12-11).
- Commit UI.
- Nodding binary or too-large files one change at a time; those get whole-file nods only.
- `git init` or new projects. That is story 2.3, Start a project.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-05 | Accept file | `a.ts` modified | `git diff` is empty for `a.ts`; it leaves the list | — |
| E02-REQ-05 | Accept deleted / new | A deleted file; an untracked file | The deletion is staged; the new file is staged | — |
| E02-REQ-06 | Reject file | `a.ts` modified | Working file equals the staged copy | — |
| INV-3 | Reject new file | An untracked `b.ts` | `b.ts` is gone from disk | — |
| E02-REQ-06 | Reject deleted | A deleted tracked file | Restored from the staged copy | — |
| E02-REQ-08 | Accept one change | A file with changes at line 3 and line 40; accept the first | Only line 3's change is staged; line 40 is still unstaged | — |
| E02-REQ-09 | Reject one change | Same file; reject the second | Line 40 is back to staged; line 3's change stays | — |
| E02-REQ-07 | Next change | 3 changes, the view at the top | Taps move to changes 1, 2 and 3, then wrap to 1; after a nod, the view stays at the next remaining change | — |
| E02-REQ-10 | Stale | The agent writes `a.ts` after the diff was shown; the user rejects | Refused: "The file changed. Here is the new diff." Nothing written | The diff refreshes |
| INV-3 | Undo | Reject one change, then tap Undo within the notice | The working file is back as it was before the reject | Undo is refused if the file changed since |
| INV-4 | Mode kept | An executable file; accept one change | The staged entry keeps mode 100755 | — |

**Decisions (the user, 2026-12-11):**
- Q1a, Undo for reject:
  - No confirmation step. After each reject (whole file or one change), a notice "Rejected <what> · Undo" shows for about 8 s.
  - Omnod keeps the file's pre-reject working text, and for a new file its bytes, in memory until the notice goes. Undo writes it back only if the file is still as the reject left it; otherwise Undo is refused with a reason.
  - Accept needs no undo.
- Q2a: nodding stays allowed while the agent works; the stale check (E02-REQ-10) protects.
- Change cards in chat (the user, while testing 2.1 and at approval):
  - A card shows `✎ name +n −n`. The counts are live while the turn that made the change runs.
  - At that turn's end, the server freezes them into the item (`add`, `del`), so after the turn the card never changes; they are saved with the transcript.
  - No "no changes" state. Tapping a card opens the file's current diff.
  - Live state otherwise lives in the Changes sheet and the header count.

</frozen-after-approval>

## Code Map

- `server/utils/changes.ts` (2.1):
  - `readDiff` returns `staged` and `working`; `ChangeWatcher.subscribe` and `refreshDiffs` resend after a nod.
  - After a nod, run an immediate poll rather than waiting 1.5 s.
- `server/utils/git.ts` (2.1) -- `git()` (no-shell spawn) and path vetting. Needs a variant that writes stdin (for `hash-object -w --stdin`).
- `server/routes/_ws.ts` -- next to `diff` and `diff_close`, add `nod {path, scope:'file'|'change', index?, verdict:'accept'|'reject', stagedHash, workingHash}`; the reply is `{t:'nod', ok, message?}`.
- `app/components/DiffView.vue` -- `unifiedMergeView(...)`, read-only. `getChunks(view)` from `@codemirror/merge` gives the chunks to step through; scroll to a chunk with `EditorView.scrollIntoView`.
- `app/composables/useOmnod.ts` -- `state.diff`; add `nod()` and the refusal notice.
- New: `server/utils/nod.ts`.

## Tasks & Acceptance

**Execution:**
- [x] `server/utils/nod.ts`:
  - **Whole file:**
    - accept: `git add -A -- <path>`;
    - reject, tracked: `git restore --worktree -- <path>` (`checkout --` fallback);
    - reject, untracked: delete the file.
  - **One change:**
    - Recompute the chunks on the server with `@codemirror/merge`'s `diff(staged, working)` over the server's own texts, so the server never trusts client offsets.
    - accept: the new index text = staged with that chunk applied → `git hash-object -w --stdin`, then `git update-index --cacheinfo <mode>,<sha>,<path>`; the mode is kept from the index entry.
    - reject: the new working text = working with that chunk reverted → atomic write (temp file + rename), keeping the file mode.
  - **Before any write:** check both hashes (sha1 of the texts) against the current texts → E02-REQ-05..10.
- [x] `server/utils/git.ts` -- stdin-capable `git()`.
- [x] `server/routes/_ws.ts`, `changes.ts` -- the `nod` message; an immediate poll and diff resend after a nod.
- [x] `app/components/DiffView.vue` and a new `NodBar.vue` -- the bar at the top of the diff screen:
  - **[✓ file] [✗ file]**, then **[↓ next change n/m] [✓] [✗]**, every target at least 44 px;
  - next change scrolls to the following chunk and wraps;
  - the current chunk is outlined;
  - per-change buttons are hidden for binary files;
  - after a nod, the view stays at the next remaining chunk.
- [x] `server/utils/nod.ts`, `useOmnod.ts` -- reject keeps an in-memory undo copy (about 8 s); an `undo {token}` message.
- [x] `useOmnod.ts` -- `nod()`, hashes of the shown texts, and a stale refusal that shows a short notice and refreshes.
- [x] `server/utils/session.ts` / `sessions.ts`, `ChatItem.vue` -- freeze `add`/`del` into the turn's change items at turn end; `restoreItems` keeps them; the card shows frozen counts, or live ones while its turn runs
- [x] `test/nod.test.ts` (temp repos: every matrix row) and `test/server.test.ts` (e2e: one per-change reject and one stale refusal).
- [x] `EXPERIENCE.md` -- replace "the Changes sheet holds the diffs" with the 2.1 and 2.2 shape (the list in the sheet; the diff full width with the nod bar).

**Acceptance Criteria:**
- E02-REQ-07: WHEN the user taps next change on the phone, the view shall scroll to and outline the next remaining change, wrapping to the first.
- INV-3: WHEN the user rejects a change on the phone, that change shall be absent from the working file on disk.

## Implementation Notes

- **Hashes come from the server and are echoed back.** Each `diff` message carries `stagedHash` (the index entry, `mode:oid`, or `none`) and `workingHash` (sha1 of the working file's bytes with its executable bit, a link's target, or `none`); the phone sends back the pair of the diff it shows. This covers binary and too-large files, which the phone never receives as text, and catches mode changes. The staged text is read by blob id (`git cat-file blob <oid>`), so it is always the entry that was hashed.
- **Chunks:** the server uses `Chunk.build` with `{ scanLimit: 500 }` over `\n`-normalised texts, as `unifiedMergeView` does. The phone also sends the chunk's ranges; the server only uses them to check (or find) its own chunk, and refuses as stale when none matches. Incremental updates in the view can differ from a fresh build, so a stale refusal rebuilds the phone's view.
- **Byte-exact per-change nods:** the change is mapped to line ranges and applied to the raw bytes split into lines with their own breaks (`\r\n`, `\r`, `\n`), so CRLF files, a missing last newline and invalid UTF-8 elsewhere stay byte for byte.
- **`update-index --cacheinfo` paths are repo-relative**, so the project's prefix is added there; `ls-files` and `add`/`restore` take project-relative literal paths (`--literal-pathspecs`).
- **Omnod's own writes** (a nod, an undo) poll at once and are not reported as fresh: no change card or live dot for them. The reply is sent after that poll, so the new list and diff reach the phone first.
- **Undo** copies live 12 s on the server (the phone shows Undo 8 s); files over 32 MiB are rejected without an undo copy and the notice says so.
- **After a whole-file nod** the phone returns to the Changes list (the plan left this open).
- **Change cards:** `live: true` while their turn runs (counts from the Changes list); the server freezes the last counts seen into `add`/`del` (`freeze` wire message) when the session goes idle or exits, before `busy:false` and the transcript save. A card made between turns (a hand edit) is frozen at once.

## Plan Change Log

## Review Triage Log

### Pass 1 (quick), 2026-12-11

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | Omnod's own nod can be reported as fresh (a card for its own write) | medium | patch | `quiet` set after the write; a poll in between sees a new sig |
| 2 | Whole-file nods check the hash before slow git spawns (INV-4 window) | medium | patch | The per-change path re-hashes before writing; the whole-file paths don't |
| 3 | A per-change reject on a new file writes 0 bytes instead of deleting it (INV-3) | high | patch | The staged side is `''`; `canChange` allows it |
| 4 | Frozen card counts can differ from what the card showed | medium | patch | `liveCounts` is updated only on `fresh`; poll, then freeze from the list |
| 5 | Per-change accept skips eol and clean filters | low | patch | `hash-object --stdin` without `--path`; one-flag fix |
| 6 | A throwing nod never replies; the bar stays busy | medium | patch | `.catch(() => {})` per message; no client timeout |
| 7 | No automated test for next change, wrap and outline (E02-REQ-07) | low | defer | No Vue component test setup; covered by the builder's headless browser check and by the user's check on the phone |
| 8 | EXPERIENCE.md contradicts itself on cards | low | patch | Fixed by the coordinator |
| 9 | DESIGN.md change card still has the dot | low | patch | Fixed by the coordinator |

## Design Notes

- **The server recomputes the chunks** from its own staged and working texts with the same library the phone uses, so "change n" means the same thing on both sides. The hashes guarantee the texts match.
- **Accepting one change never builds a patch.** It writes the new blob into the index directly with `hash-object` and `update-index`, which has no hunk-context fuzz and no `git apply` failures.

