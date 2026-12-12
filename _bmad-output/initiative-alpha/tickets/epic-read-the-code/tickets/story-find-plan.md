---
title: 'Find'
type: feature
ticket: '2'
created: '2026-12-12'
status: done
baseline_revision: '967836d7c98d21df75292ae98245cadef3562c75'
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

**Traces:** E03-REQ-04, E03-REQ-05, OKR-1

**Problem:** On the phone the user can only reach a file by opening folders one at a time, and cannot look for where something is used.

**Approach:** A name box in the Files sheet finds files by part of their name, and a Search sheet searches the project's text; tapping a text result opens the file view at that line. Reading only.

## Boundaries & Constraints

**Always:**
- Reading only: search never writes, stages or changes a file.
- Only the open project: results are files inside it; a path from the phone is vetted like `read`'s.
- Two small toggles under the Search sheet's box (the Files sheet's name box has its own pair, see below): **`.*` Pattern** (off: the text is searched as typed; on: a regular expression, git grep `-E`) and **`Aa` Match case** (off: any case; on: exact case). Both start off and are remembered on the phone. An invalid pattern shows "Not a valid pattern" and no results.
- Results are bounded, and a capped list says so.
- Loopback only, no native modules, plain `child_process` (git).
- Decision (the user, 2026-12-12, replaces one box for both): two places, like VS Code's Explorer and Search. The **Files sheet** gets a name box at its top: file names filter instantly as the user types; while it has text, matching files replace the tree, and clearing it brings the tree back. A new **Search sheet** (☰ Search, sliding in from the left like Files) searches the files' text: its box, the two toggles under it, and the grouped results; the search runs when the user presses the keyboard's search key (Enter).
- Decision (the user, 2026-12-12): Pattern and Match case toggles as little icons under the Search box (above).
- Decision (the user, 2026-12-12, replaces fuzzy name find): the Files sheet's name box has the same two toggles, its own (remembered separately). It matches the file's own name only, never its folders or its contents: Pattern off = the name contains the text, Pattern on = a JavaScript regular expression tested against the name (invalid → "Not a valid pattern"); Match case off = any case. The match is marked in the name. Order: names starting with the text first, then shorter names, then tree order.
- Decision (the user, 2026-12-12): text results are grouped by file: a file row (name, folder dimmed, number of matches) with its matching lines under it (line number, the line with the match marked); tapping the file row folds its lines away and back. Tapping a line opens the file there.
- Decision (the user, 2026-12-12): in the Search sheet's icon row, beside `.*` and `Aa`, two icons fold every file's lines away and unfold them all.

**Never:**
- Edit or save files (story 3.3, Fix by hand).
- Replace across files, or search options beyond the two toggles (no whole word, no include/exclude globs).
- Search `.git`, git-ignored files, or binary files.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E03-REQ-04 | Part of a name | `nodb` in Omnod's repo | `app/components/NodBar.vue` listed (and its test) | No error expected |
| E03-REQ-04 | Name only | `utils` | Only files whose own name holds `utils`; files merely inside a `utils/` folder are not listed | — |
| E03-REQ-04 | No match | `zzqx` | "No files match" | — |
| E03-REQ-05 | Text search | `freezeChanges` | Each matching line: path, line number, the line with the match marked | No error expected |
| E03-REQ-05 | Pattern on | `.*` on, `freeze\w+` | Lines matching the expression | `.*` on, `(` → "Not a valid pattern", no results |
| E03-REQ-05 | Match case | `Aa` on, `freezechanges` | No results; off: the `freezeChanges` lines | — |
| E03-REQ-05 | Several hits in a file | `changeWatcher` | One file row with its count, its lines under it; tapping the row folds them | — |
| E03-REQ-05 | Many matches | `const` | At most 300 lines; "Showing the first 300" | — |
| E03-REQ-05 | Tap a result | tap `server/utils/session.ts:NNN` | File view opens that file with line NNN in view and marked | File gone: the file view's own "deleted" note |
| E03-REQ-05 | Odd input | `-e`, `--no-index`, `$(x)`, a lone space | Searched as text; never read as a git option or shell | Empty or space-only input: nothing searched |
| E03-REQ-05 | Not a git project | the home folder opened | Same results (git grep `--no-index`, `.gitignore` honoured) | — |
| E03-REQ-05 | Slow search | huge tree | Stops after 10 s with what it has and "Search stopped early" | — |

</frozen-after-approval>

## Code Map

- `server/api/files.get.ts` + `server/utils/attach.ts` `listProjectFiles` -- the project's file list (git ls-files tracked + untracked, not ignored; walk outside git; cap 5,000). Reuse for name find; the phone filters it as you type, no round trip per letter.
- `server/utils/git.ts` -- `git()` runner, `pathInside`, `splitNul`, `gitPrefix`. Add search beside it in a new `server/utils/search.ts`.
- `server/routes/_ws.ts` -- add `search {q, rid}` → `{t:'search', rid, q, hits:[{path, line, text}], capped, stopped}`. Keep `rid` so a slow old search never overwrites a newer one.
- `app/components/FilesSheet.vue` -- add the name box above the tree; the tree shows when the box is empty.
- New `app/components/SearchSheet.vue` -- the text search sheet; `app/app.vue` layer `{k:'search'}` (a sheet like `files`, kept plain JSON in history) and `app/components/AppMenu.vue` gets ☰ Search.
- `app/components/FileView.vue` -- add an optional `line` prop: scroll it into view (centred) and mark it once the text is in.
- `app/app.vue` -- `openFile(path)` and the `{k:'file', path}` layer gain `line?`; history entries stay plain JSON (`entry()`), the line travels in them so back/forward keeps it.
- `app/composables/useOmnod.ts` -- state for the query, name hits, text hits, `search(q)`; the query and results survive closing the sheet (like `expanded`).
- `app/utils/editor.ts` -- shared CodeMirror setup; add the line-mark decoration here.
- Reuse `treeOrder` (`server/utils/changes.ts`) only for ties; don't change it.
- Tests: `test/components/FilesSheet.test.ts` exists (happy-dom); `test/tree.test.ts` shows temp-repo set-up for a new `test/search.test.ts`.

## Tasks & Acceptance

**Execution:**
- [x] `server/utils/search.ts` -- `searchText(root, q)`: `git grep -n -I -F --untracked --exclude-standard [-i] -e <q> -- .` inside a repo, `git grep --no-index --exclude-standard …` outside; `-e` keeps `q` from being an option; spawn with a 10 s kill and stop reading at 300 hits; each line trimmed to about 200 characters around the match; paths relative to the project and checked with `pathInside`.
- [x] `server/routes/_ws.ts` -- `search` message as in the Code Map; empty/space-only `q` replies with no hits.
- [x] `app/composables/useOmnod.ts` -- `find` state (query, text hits, capped/stopped, searching) and `searchText(q)`; drop replies whose `rid` is not the latest; clear on project switch.
- [x] `app/utils/find.ts` -- `matchFiles(files, q, options)`: the file's own name only, per the name-box decision; top 50.
- [x] `app/components/FilesSheet.vue` -- name box (type=search) at the top; matching files (name, folder dimmed) replace the tree while it has text.
- [x] `app/components/SearchSheet.vue`, `app/components/AppMenu.vue` -- the Search sheet: box (type=search, `enterkeyhint="search"`), the two toggles, grouped results per the decisions; long lines wrap, no sideways scroll; ☰ Search opens it.
- [x] `app/components/FileView.vue` + `app/utils/editor.ts` -- `line` prop: once the text is in, centre that line and mark it; a later resend of the file keeps the mark on the same line number.
- [x] `app/app.vue` -- `openFile(path, line?)`; the `search` sheet layer; a text hit opens over the Search sheet so ‹ back returns to the results.
- [x] `test/search.test.ts`, `test/find.test.ts`, `test/components/FilesSheet.test.ts`, `test/components/SearchSheet.test.ts` -- the matrix rows; option-looking input; outside git; the cap.
- [x] `EXPERIENCE.md` -- Files sheet row: the name box; a new Search sheet row; ☰ Menu lists Search.

**Acceptance Criteria:**
- E03-REQ-04: WHEN the user types `nodb` in the Files sheet's name box, the phone shall list `NodBar.vue`.
- E03-REQ-05: WHEN the user searches `freezeChanges` in the Search sheet, the phone shall list the matching lines with path and line number.
- E03-REQ-05: WHEN the user taps a text result, the phone shall open the file view with that line in view and marked, and ‹ back shall return to the same results.
- WHEN the user closes and reopens the Files or Search sheet, the phone shall still show its last query and results.

## Implementation Notes

- `treeOrder`/`nameOrder` moved unchanged to `shared/order.ts` so the phone can break name-find ties with them; `server/utils/changes.ts` re-exports both.
- Name box reworked after the user tried it: the file's own name only (no folder fallback, no letters-in-order), its own Pattern/Match case pair (`omnod.findNames` in localStorage, apart from Search's `omnod.find`), the match marked; `matchFiles` returns `{ files }` or `{ invalid: true }`, ordered by starts-with, then name length, then `treeOrder`. The fuzzy ranking note below no longer applies.
- Name ranking (superseded): a match at the name's start beats a run inside a word (`fview` lists FileView.vue above DiffView.vue, whose name holds `fview` contiguously); among names that start with the text, the shorter name first.
- `search` runs outside the per-phone message queue (a 10 s search never delays the next message); a newer search from the same phone aborts the older one. `--column` gives the first match's byte so long lines are cut around it; with Pattern on the phone marks matches with a JavaScript RegExp of the same text (POSIX and JS differ at the edges: an unreadable one marks nothing).

## Plan Change Log

## Review Triage Log

**Pass 1 (quick lens):** high 0, medium 3, low 4, false 0, maybe-false 0; 1 rejected.

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | Name find cuts at 50 (and the 5,000-file list) without saying so | medium | patch | `matchFiles` slices silently; `find.files.truncated` unread. Say "Showing the first 50" and when the file list was cut |
| 2 | Colours: match marks and hit line use `status-waiting` (reserved for waiting); pressed toggle uses `accent` | low | patch | DESIGN.md Colour roles. Neutral tint (`ink-strong` mix) for marks and the hit line; pressed toggle `ink-strong` on `surface-raised`, no accent |
| 3 | A match past the first 1 MB of a huge line shows blank | low | reject | Needs a single line over 1 MB with the first match beyond it (a tracked minified bundle); rare, and the fix adds branches |
| 4 | Any git exit 128 with Pattern on reads "Not a valid pattern"; a fatal error with Pattern off reads "No lines match" | medium | patch | `finish` maps only on code. Tell a refused pattern from other failures by git's stderr; other failures say "Search failed" |
| 5 | The ws error reply drops `regex`/`matchCase`, so a failed search with a toggle on shows nothing | medium | patch | `_ws.ts` `.catch` reply; echo the toggles |
| 6 | No test for landing on the line (FileView `line`, `markLine`, kept across a resend) | low | patch | Matrix row "Tap a result" lacks a covering test |
| 7 | Stale fuzzy wording in `test/find.test.ts` header and the plan's find.ts task | low | patch | Reword |
| 8 | Name find skips git-ignored files the tree shows (`node_modules`) | low | patch | Intended (like VS Code's quick open; the text search behaves the same in a repo); say so in EXPERIENCE.md |

## Design Notes

- **Names on the phone, text on the server.** The file list is already fetched for `@`; filtering it locally makes name find instant. Text needs the files, so it is one `git grep` per search.
- **git grep** honours `.gitignore`, skips binaries (`-I`) and `.git`, works outside a repo with `--no-index`, and needs nothing installed (no ripgrep here).

## Verification

**Commands:**
- `npx vitest run test/search.test.ts test/find.test.ts test/components/FilesSheet.test.ts test/components/SearchSheet.test.ts` -- expected: pass
- `npm run build` -- expected: success

**Manual checks (if no CLI):**
- Headless Chromium (CDP) on a throwaway server: type `nodb`, see `NodBar.vue`; search `freezeChanges`, tap a hit, the file view shows that line marked; ‹ back shows the results.
- On the phone: the same, plus the keyboard's search key.
