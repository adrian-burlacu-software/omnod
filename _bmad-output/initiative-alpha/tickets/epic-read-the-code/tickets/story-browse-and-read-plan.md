---
title: 'Browse and read'
type: feature
ticket: '1'
created: '2026-12-11'
status: done
baseline_revision: '7b32406288a3f73da6f17b01c0dc1f33b03d89ff'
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

**Traces:** E03-REQ-01, E03-REQ-02, E03-REQ-03, INV-7, OKR-1

**Problem:** The phone shows diffs of changed files, but the user cannot browse the project or read a file that hasn't changed.

**Approach:**
- **Files sheet:** a sheet from the left (☰ → Files) shows the project tree. Folders load when opened, and changed files carry a dot.
- **File view:** tapping a file opens it full width over chat in a read-only CodeMirror view, reusing the diff view's theme and language setup. Each open file gets a tab, with ‹ back.

Two carry-overs from Nod:
- a Vue component test setup, whose first test covers the nod bar's next change;
- a plain "Too many changes to list" message in place of a stale Changes list.

## Boundaries & Constraints

**Always:**
- INV-7: changed files are marked in the tree. The marks come from the Changes list, so they agree with it.
- Read-only: never write files or git.
- Paths stay inside the project, with a realpath check, as in 2.1. A link pointing outside the project is shown but cannot be opened.
- **The tree:**
  - It lists everything, dot-files and `node_modules` included, except `.git`.
  - Folders come first, then files, by name, in the same order as the Changes list (`treeOrder`).
- Files over 512 KB, or with NUL bytes, open as "Binary or too large to show", the same limit as diffs.

**Never:**
- Editing or saving. That is story 3.3, Fix by hand.
- File-name or text search. That is story 3.2, Find.
- Line numbers that jump from elsewhere. That is also story 3.2.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-01 | Open the sheet | The project root | Its folders and files, folders first; changed files have a dot | Unreadable folder: "Can't read this folder" |
| E03-REQ-01 | Expand a folder | Tap `server/` | Its children load and show indented; tapping again collapses it | — |
| INV-7 | Live mark | The agent edits `a.ts` while the sheet is open | `a.ts` gets its dot within one poll | — |
| E03-REQ-02 | Read | Tap `app.vue` | Full width, syntax colours, wrapped lines, the file name in the tab | — |
| E03-REQ-02 | Binary or big | An image, or a 2 MB log | "Binary or too large to show" | — |
| E03-REQ-02 | Live file | The agent changes an open file | The view updates in place and keeps its scroll position | A deleted file shows "This file was deleted" |
| E03-REQ-03 | Tabs | Open `a.ts`, then `b.ts`, then close `b.ts` | The tabs are `a.ts`, then `a.ts` and `b.ts`, then `a.ts` showing | Closing the last tab returns to chat |
| E03-REQ-01 | Outside link | A link pointing out of the project | Shown with ↗, but opening it is refused | "Outside the project" |
| — | Too many changes | `git status` output over the cap | Changes says "Too many changes to list. A `.gitignore` for build folders such as node_modules helps." | — |

**Decision (the user, 2026-12-11):** no edge swipes for now. The sheets open from ☰ → Files and ☰ → Changes, plus the header count for Changes. EXPERIENCE.md drops "swipe in from the edge".

</frozen-after-approval>

## Code Map

- `server/utils/changes.ts`:
  - `readWorking` (512 KB, NUL, realpath) and `treeOrder`: reuse both.
  - The `too-big` branch in `scanChanges` returns null today; make it publish a `tooMany` state instead.
- `server/utils/git.ts` -- path vetting.
- `server/routes/_ws.ts` -- add `ls {dir}` → `{t:'ls', dir, entries:[{name, kind:'dir'|'file'|'link-out'}]}`, and `read {path}` (subscribe) / `read_close`, mirroring `diff`/`diff_close`.
- `ChangeWatcher.refreshDiffs` -- the subscription pattern (sig of size + mtime, pending flag) to follow for open files.
- `app/components/DiffView.vue`:
  - theme, language-by-extension, and update-keeping-scroll;
  - move the shared editor setup to `app/utils/editor.ts` and use it in both views.
- `app/components/ChangesSheet.vue`, `app/app.vue` (layer and history handling for the sheets), `AppMenu.vue` (☰ Files and open files).
- New:
  - `app/components/FilesSheet.vue`, `FileView.vue`, `FileTabs.vue`;
  - `server/utils/tree.ts`;
  - `vitest` component setup with `@vue/test-utils` and `happy-dom` (dev-only, pure JS).

## Tasks & Acceptance

**Execution:**
- [x] `server/utils/tree.ts` -- `listDir(root, rel)`: one level, vetted, sorted; link targets checked -- E03-REQ-01
- [x] `server/routes/_ws.ts`, `changes.ts` -- `ls`; `read`/`read_close` with live resend; the `tooMany` state
- [x] `app/utils/editor.ts` -- the shared CodeMirror setup, used by `DiffView.vue` and the new `FileView.vue` -- consolidate rather than copy
- [x] `FilesSheet.vue`, `FileView.vue`, `FileTabs.vue`, `app.vue`, `AppMenu.vue`, `useOmnod.ts` -- the sheet, the view, tabs, back handling, ☰ entries, and dots from `state.changes` -- E03-REQ-01..03
- [x] `vitest.config.ts` and `package.json` -- a component project (happy-dom) next to the node tests; `test/components/NodBar.test.ts` (next change, wrap) and `FileTabs.test.ts`
- [x] `test/tree.test.ts` and `test/server.test.ts` -- the matrix rows (including outside link, binary, deleted while open, too many)
- [x] `EXPERIENCE.md` -- the Files sheet and file view as built; remove the edge-swipe entries (Files, Changes, and "swipe a sheet closed")

**Acceptance Criteria:**
- E03-REQ-02: WHEN the user opens a file on the phone, the code shall show at full width with syntax colours and no sideways page scrolling.
- INV-7: WHILE the Files sheet is open, a file the agent changes shall gain its dot without a reload.

## Implementation Notes

- Navigation in `app.vue` is now one stack of layers (overlays alone; sheets and screens stacked), each history entry carrying the whole stack. Nuxt's minimal router writes `{}` over the entry it lands on after every popstate, some time later; by reading the code, the old handling would also lose the Changes sheet under a diff when Changes was opened from ☰ (not checked against the old build). `onPop` now reads in the capture phase and re-stamps the entry from `useRouter().afterEach`, and steps that follow a pop wait for it.
- ‹ back from a file opened in the Files sheet returns to the sheet (as a diff returns to Changes); ☰ Files from that file does the same. Opened from ☰ or with a sheet over it, the file view sits under the sheet.
- The file view follows links inside the project (`readWorking(..., { follow: true })`); a link to nothing says "This link points to nothing"; a missing path behind a link out says "Outside the project", never "deleted".
- `tooMany`: after it, the next list that fits is a new baseline (no flood of change cards). Its cap is a test knob (`ChangeWatcher.statusMaxBytes`); the e2e server test does not cover it.
- Folders with changes inside carry a dot too.

## Plan Change Log

## Review Triage Log

### Pass 1 (quick), 2026-12-11

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | Each Changes message re-lists every expanded folder, node_modules included | medium | patch | `watch(changes, refresh)`; `expanded` keeps hidden folders |
| 2 | Files outside the Changes list (ignored, no git) never appear while the sheet is open | low | patch | Refresh fires only on `changes`; now also on sheet open and turn end |
| 3 | Dots miss changed files reached through an in-project folder link | low | reject | Rare; mapping link paths to real paths adds complexity |
| 4 | With too many changes the header count disappears | low | patch | `files.length` is 0 when `tooMany` |
| 5 | The NodBar test doesn't drive DiffView's real next step | low | defer | Mounting CodeMirror in happy-dom; the pure helper and the bar are covered |
| 6 | No component test for the live dot (the INV-7 criterion) | low | patch | Adds a FilesSheet test |
| 7 | The summary doc and wireframes still mention edge swipes | low | patch | Fixed by the coordinator |

## Design Notes

- **Lazy tree.** Reading one folder at a time scales to `node_modules`, and listing everything up front (attach.ts caps at 5,000 files) would hide some. The tree keeps expanded folders open while the sheet is closed.
- **Read subscription** mirrors 2.1's diff subscription: one open file per phone, resent when its size or mtime changes.

