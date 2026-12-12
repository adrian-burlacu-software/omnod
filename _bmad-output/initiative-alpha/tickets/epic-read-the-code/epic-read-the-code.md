---
type: epic
title: "Read the code"
parent: initiative-alpha
covers: [CAP-4]
okrs: [OKR-1]
invariants: [INV-4, INV-7]
sources:
  - _bmad-output/initiative-alpha/initiative-alpha.md
  - _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md
companions:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
after: [epic-nod]
refined: true
risk: medium
status: done
---

# Read the code

## Description

The user browses the project, reads files comfortably on a narrow screen, and fixes small things by hand; hand edits go through E02's review.

## Outcome

The user finds and reads any project file from the phone (OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 — Comfortable to work in | The user's judgment after a week of use | Terminal agent on the phone | I finished real tasks through Omnod without needing the terminal | I reached for Omnod by choice during the week | I stopped opening a terminal for agent work on the phone | The user's verdict at the end of the week; no usage log | — |

## Invariants

- **INV-4 — No overwrites:** IF the user and an agent change the same file, THEN Omnod shall keep both changes without silently discarding either.
- **INV-7 — Nothing hidden:** Omnod shall show every file change in the project in review, whichever agent or tool made it.

## Requirements

- **E03-REQ-01 — Project tree:** WHEN the user opens the Files sheet, the phone shall show the project's folders and files, with changed files marked.
- **E03-REQ-02 — Read a file:** WHEN the user taps a file, the phone shall show it at full width with syntax colours.
- **E03-REQ-03 — Tabs:** WHILE files are open, the file view shall keep a tab for each until the user closes it.
- **E03-REQ-04 — Find a file:** WHEN the user types part of a file name, the phone shall list the matching project files.
- **E03-REQ-05 — Search text:** WHEN the user searches for text, the phone shall list the matching lines.
- **E03-REQ-05 — Jump to a line:** WHEN the user taps a search result, the phone shall open the file at that line.
- **E03-REQ-06 — Edit and save:** WHEN the user edits a file and saves, Omnod shall write the file.
- **E03-REQ-07 — Hand edits in review:** WHEN the user saves a hand edit, the phone shall show it in Changes like any other change.
- **E03-REQ-08 — Both edits survive:** IF the agent changed the file after the user started editing, THEN Omnod shall refuse the save and show both versions without discarding either.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | Browse and read: the Files sheet, the full-width file view with tabs | E03-REQ-01..03 | INV-7 | OKR-1 |
| **S2** | Find: file names and text search, jumping to the line | E03-REQ-04, E03-REQ-05 | — | OKR-1 |
| **S3** | Fix by hand: edit, save, review, and both edits survive | E03-REQ-06..08 | INV-4, INV-7 | OKR-1 |

## Done when

- The user finds and reads any project file from the phone.
- A hand edit appears in review like any other change (INV-7).
- A hand edit and an agent edit to the same file both survive (INV-4).

## Boundaries

- Non-goal: language servers and IDE features (extensions, debugger, build tasks).
- Non-goal: asking about a code selection (later).
- Touch point: the CodeMirror setup; owner: epic-nod.

## References

- parent — _bmad-output/initiative-alpha/initiative-alpha.md, section Capabilities
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E03)

## Notes

- Saved from the PRD: files open in tabs; CodeMirror 6; one file at full width; files and search as swipe-in sheets until OQ-4 settles the panes.
- Saved from the PRD: the agent's icon stopping is the cue that editing is safe.
- Decision: 2026-12-11 — the user approved the three-story split: browse and read, find, fix by hand.
- Decision: 2026-12-11 — the user left Vue component testing to the builder; story 1 adds a component test setup (deferred from Nod's E02-REQ-07).
- Parked: maybe block hand edits to a file for a few seconds after the agent last changed it.
