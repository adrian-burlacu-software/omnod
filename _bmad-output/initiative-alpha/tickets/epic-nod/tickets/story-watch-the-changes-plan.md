---
title: 'Watch the changes'
type: feature
ticket: '1'
created: '2026-12-11'
status: built
baseline_revision: '596bb1f2912821e5278e11caf4ad579c40b513c0'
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

**Traces:** E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-04, INV-7, OKR-1

**Problem:** The phone shows what the agent says, not what it changed. To review, the user still needs a terminal and `git diff`.

**Approach:** The server polls the open project's git state and pushes the changed files, with their `+n −n`, over the WebSocket. The phone lists them in the Changes sheet, and tapping one shows a read-only CodeMirror 6 diff: the staged copy against the working file. The diff refreshes while the file changes.

## Boundaries & Constraints

**Always:**
- INV-7: every change shows, whoever made it: agent, user or another tool. "Changed" means the working file differs from git's staged copy, new untracked files included, ignored files excluded.
- Read-only: never write the index or the files, and never run a git command that writes.
- Loopback only; plain `child_process` git, no shell; paths must stay inside the project.
- Polling runs only while a phone is connected and a project is open.

**Never:**
- Accept, reject, next change or staging. Those are story 2.2, Nod.
- Creating projects or `git init`. That is story 2.3, Start a project.
- Browsing or editing files, the Files sheet, or file tabs. Those belong to the Read the code epic.
- A recursive `fs.watch`: on this phone it blocks for about 2 s over node_modules.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-01 | Edits and new files | The agent edits `a.ts` and creates `b.ts` | Both listed with `+n −n`; header count 2 | — |
| E02-REQ-01 | Ignored and staged | A change in `node_modules/`, a file already fully staged | Neither listed | — |
| INV-7 | Outside change | `echo x >> c.ts` in a terminal | `c.ts` appears within about 2 s without a reload | — |
| E02-REQ-03 | Live diff | The diff of `a.ts` is open while the agent writes it | The diff updates in place, and its scroll position is kept | — |
| E02-REQ-03 | Deleted file | The working file is removed | Listed as deleted; its diff shows every line removed | — |
| E02-REQ-04 | Big or binary | A file over 512 KB, or with a NUL byte | Listed, with "Binary or too large to show" instead of a diff | — |
| E02-REQ-01 | Not a git repo | The project has no `.git` | Changes sheet: "Not a git repository" (2.3 adds setup) | — |
| E02-REQ-01 | No changes | Clean tree | "No changes since the last review" | — |
| E02-REQ-01 | Change card | The agent edits `a.ts` mid-turn | One card for `a.ts` in the stream, its counts live; a tap opens the diff | — |

**Decisions (the user, 2026-12-11):**
- Q1b: the Changes sheet holds the list. Tapping a file opens its diff **full width** over chat, with ‹ back to the list; Android back does the same.
- Q2a: change cards in the chat stream, in this story.
  - A card appears once per file, at the point in the stream where Omnod first sees that file changed during the current session.
  - It shows the name and the live `+n −n`, with a dot while the file is changing (it changed at the last poll).
  - Tapping it opens that file's diff.
  - It never shows diff lines.
  - When the file is no longer changed, the card says "no changes" in muted text.
  - Cards are chat items, so they are saved and restored with the transcript.

</frozen-after-approval>

## Code Map

- `server/utils/attach.ts` -- `git()` (no-shell spawn with timeout) and `listProjectFiles`'s `status --porcelain -z` parsing and in-project path check: reuse them by moving `git()` to a shared `server/utils/git.ts`.
- `server/utils/sessions.ts` -- `current` project and `hello`: send `changes` in hello, and start or stop the watcher on project switch.
- `server/utils/hub.ts` -- `broadcast`; the peer count decides whether the watcher runs.
- `server/routes/_ws.ts` -- add `diff {path}` (subscribe) and `diff_close`.
- `app/components/ChatItem.vue` -- add the change card kind; `session.ts` `restoreItems` vets kinds.
- `app/composables/useOmnod.ts` -- `state.changes`, `state.diff`; handlers for `changes` and `diff`.
- `app/components/AppHeader.vue` -- live-change count. `AppMenu.vue` -- add ☰ Changes.
- `app/app.vue` -- layers and history: sheets close on Android back, following the Sessions and Settings pattern.
- New: `server/utils/changes.ts` (poller), `app/components/ChangesSheet.vue`, `app/components/DiffView.vue`.
- `app/assets/omnod.css` and `DESIGN.md` -- tokens `status-add`, `status-remove`, `surface-raised`, `typography.code`.

## Tasks & Acceptance

**Execution:**
- [x] `server/utils/git.ts`, `attach.ts` -- move `git()` and path vetting into a shared module -- reuse
- [x] `server/utils/changes.ts` -- the poller:
  - every 1.5 s while watched: `git status --porcelain -z --untracked-files=all`, then `git diff --numstat -z` for working against index;
  - new files: their line count;
  - emit `{t:'changes', files:[{path, status, add, del}]}` only when the list changed;
  - for each subscribed path, send `{t:'diff', path, staged, working}` when its size, mtime or status changed;
  - `staged` comes from `git show :<path>` (empty for untracked);
  - 512 KB and binary cap;
  - E02-REQ-01..03
- [x] `server/utils/sessions.ts`, `server/routes/_ws.ts` -- changes in hello; watch the current project; diff subscribe and close
- [x] `package.json` -- `codemirror`-family packages (`@codemirror/merge`, `@codemirror/view`, `@codemirror/state`, language packs for js/ts/vue/css/html/json/md/py) -- pure JS, no native code
- [x] `app/components/DiffView.vue`:
  - read-only `unifiedMergeView` (one column, fits phone width), line wrapping on, theme colours from DESIGN tokens, `+`/`−` gutter;
  - language picked by file extension;
  - updates keep scroll position;
  - E02-REQ-03/04
- [x] `app/components/ChangesSheet.vue`, `AppHeader.vue`, `AppMenu.vue`, `app.vue`, `useOmnod.ts` -- the sheet with its list, the count, ☰ Changes, the full-width diff screen with ‹ back, back handling, and the empty and not-git states
- [x] `server/utils/sessions.ts` + `session.ts` (`restoreItems` accepts `change`), `app/components/ChatItem.vue` -- the change card item: added once per path per session when that path first appears in `changes`; its counts come live from `state.changes`
- [x] `test/changes.test.ts` (temp git repos) and `test/server.test.ts` (e2e: an outside edit arrives as `changes`, and the subscribed diff updates) -- the matrix rows

**Acceptance Criteria:**
- E02-REQ-02: WHEN a file is edited outside Omnod, the phone shall show it in the Changes list without a reload.
- E02-REQ-04: WHEN the user opens a `.ts` diff on the phone, the code shall show with syntax colours and wrapped lines, without sideways page scrolling.

## Implementation Notes

- `git()` moved to `server/utils/git.ts` with `gitBuffer` (bytes, size cap), `pathInside`, `splitNul` and `gitPrefix`; every git call runs with `GIT_OPTIONAL_LOCKS=0`, so `git status` never refreshes the index.
- The staged copy is read with `git show --no-textconv :0:<prefix><path>`: `:0:` keeps a file name such as `0:x` from being read as a stage number.
- A change card appears when a file's status, counts, size or mtime differ from the previous poll. The first poll of a project is the baseline, so files that were already dirty when the project opened get no card.
- `ChangeCounts.vue` (the shared `+n −n`, status word and dot) and `app/utils/changes.ts` (screen-reader words) are small additions not named in the Code Map.
- DiffView is lazy-loaded (`LazyDiffView`), and each language pack loads on demand: CodeMirror stays out of the entry chunk.
- An update is applied as a set of per-range edits (from `@codemirror/merge`'s `diff`) to both copies. Replacing the whole document lost the scroll position when there were edits at both ends of the file.

- Tree order (the user, 2026-12-11, while testing): the changed files are listed in project-tree order. `treeOrder` in changes.ts puts folders before files at each level, then sorts by name; it has a test.

## Plan Change Log

## Review Triage Log

### Pass 1 (quick), 2026-12-11

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | A change card added after a session ended hides "Start again" | medium | patch | `noteChange` checks only `gone`; ChatStream shows restart only on `items.at(-1)` |
| 2 | Untracked files read all at once; a failed read drops the file from the list (INV-7) | medium | patch | Unbounded `Promise.all` in `scanChanges`; a failure returns `missing` and the file is skipped. Cap concurrency; keep failed reads listed |
| 2b | `git status` output over the cap publishes nothing | maybe-false | defer | Needs a repo with tens of thousands of untracked files to show; would be medium |
| 3 | subscribe racing refreshDiffs can send a stale duplicate diff | low | patch | `sig` set only after subscribe's awaits; makes the e2e append step flaky |
| 4 | No reply to a diff request without a project or git, so "Loading…" forever | low | patch | `subscribe` returns silently when root or prefix is null |
| 5 | A deleted file over 2,000 lines folds its middle | low | reject | The library hard-codes `deletedChunkMaxLines`; the lines are one tap away, and working around it adds complexity |

## Design Notes

- **Polling.** Recursive `fs.watch` was probed under proot: it works, but setting it up over this repo's 2,286 folders blocked for about 1.9 s. `git status` takes about 0.26 s and runs as a child process, so it doesn't block. Polling also catches every writer (INV-7). Poll only while watched, and skip a tick while the previous one still runs.
- **Diff on the client.** The server sends both texts and the phone diffs them with `@codemirror/merge`, so the same viewer serves 2.2's per-change nod (`unifiedMergeView` chunks).
- **Consolidation.** `git()` already exists in attach.ts; move it rather than copy it.


## Verification

**Commands:**
- `npm test` -- all pass, including changes.test.ts and the e2e outside-edit case
- `npm run typecheck` -- 0 errors
- `npm run build` -- succeeds; no `.node` files in `.output`

**Manual checks:**
- On the phone: ask the agent to edit a file; the count rises and the diff grows live. Edit another file in a terminal; it appears within about 2 s.
