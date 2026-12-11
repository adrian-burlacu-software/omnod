---
type: epic
title: "Nod"
parent: initiative-alpha
covers: [CAP-3]
okrs: [OKR-1]
invariants: [INV-3, INV-4, INV-7]
sources:
  - _bmad-output/initiative-alpha/initiative-alpha.md
  - _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md
companions:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
after: [epic-ask-and-watch]
refined: true
status: done
risk: medium
---

# Nod

## Description

Every change since the last review shows as a live diff, whether the agent or the user made it, and the user accepts or rejects it. This epic owns the CodeMirror setup that E03 reuses. It also lets the user start a new project: Omnod creates the project folder and opens it, ready for review from the first change.

## Outcome

The user reviews every change from the phone, and a rejected change is gone from the files while an accepted one stays (OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 — Comfortable to work in | The user's judgment after a week of use | Terminal agent on the phone | I finished real tasks through Omnod without needing the terminal | I reached for Omnod by choice during the week | I stopped opening a terminal for agent work on the phone | The user's verdict at the end of the week; no usage log | — |

## Invariants

- **INV-3 — Reject means gone:** IF the user rejects a change, THEN Omnod shall restore the affected files to their state before that change.
- **INV-4 — No overwrites:** IF the user and an agent change the same file, THEN Omnod shall keep both changes without silently discarding either.
- **INV-7 — Nothing hidden:** Omnod shall show every file change in the project in review, whichever agent or tool made it.

## Requirements

- **E02-REQ-01 — Changed files:** WHILE a project is open, the phone shall list every file whose content differs from git's staged copy, new files included.
- **E02-REQ-02 — Outside changes:** WHEN a file changes outside Omnod, the phone shall show the change without a reload.
- **E02-REQ-03 — Live diff:** WHILE the user views a changed file, the phone shall show its diff and update it as the file changes.
- **E02-REQ-04 — Readable code:** The file view shall show code with syntax colours at the phone's width.
- **E02-REQ-05 — Accept a file:** WHEN the user accepts a file, Omnod shall stage the file's current content in git.
- **E02-REQ-06 — Reject a file:** WHEN the user rejects a file, Omnod shall restore the file to its staged content.
- **E02-REQ-07 — Next change:** WHEN the user taps next change, the phone shall move to the file's next unreviewed change.
- **E02-REQ-08 — Accept a change:** WHEN the user accepts one change, Omnod shall stage that change only.
- **E02-REQ-09 — Reject a change:** WHEN the user rejects one change, Omnod shall restore that change only and keep the file's other changes.
- **E02-REQ-10 — Stale diff:** IF the file changed after the phone showed the diff, THEN Omnod shall refuse the accept or reject and refresh the diff.
- **E02-REQ-11 — New project:** WHEN the user creates a project, Omnod shall create its folder, set up git without a remote, and open it.
- **E02-REQ-12 — Set up git:** IF an opened project is not a git repository, THEN Omnod shall set up git and tell the user.
- **E02-REQ-13 — Change at that moment:** WHEN the user taps a frozen change card, the phone shall show the file's diff as it was at that turn's end.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **S1** | Watch the changes: changed files from git and a live diff in CodeMirror | E02-REQ-01..04 | INV-7 | OKR-1 |
| **S2** | Nod: accept or reject a whole file or each change, with next change | E02-REQ-05..10 | INV-3, INV-4 | OKR-1 |
| **S3** | Start a project: a new folder with git, and git set up by itself for a folder without it | E02-REQ-11, E02-REQ-12 | — | OKR-1 |
| **S4** | Change at that moment: a change card opens the diff it counted, even after commits | E02-REQ-13 | INV-7 | OKR-1 |

## Done when

- A rejected change is gone from the files and an accepted one stays (INV-3).
- A change made outside Omnod appears in review (INV-7).
- The diff updates live while the agent works, and tapping a file shows it being modified.
- The user creates a new project folder from the phone and opens it in Omnod.

## Boundaries

- Non-goal: browsing and editing code (E03).
- Touch point: the git working tree; owner: the user.
- Touch point: the app's base; owner: epic-ask-and-watch.

## References

- parent — _bmad-output/initiative-alpha/initiative-alpha.md, section Capabilities
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E02)

## Notes

- Saved from the PRD: diffs from `git diff`; merge view from `@codemirror/merge`.
- Decision: 2026-12-11 — the user added starting a new project to this epic: a new project folder from the project picker, which Omnod sets up as a git repository with no remote.
- Decision: 2026-12-11 — OQ-1 Reject without git, by the user: review relies on git. A new project gets `git init`, with no remote. An existing folder that is not a git repository gets the same setup when opened, without asking; the phone tells the user (the user: review needs git, so no confirmation).
- Decision: 2026-12-11 — accepting stages in git (the user): changes since the last review are the unstaged ones; rejecting restores from the staged copy; committing stays the user's call.
- Decision: 2026-12-11 — the user asked that a change card open the diff as it was at that turn's end, even after commits: Omnod stores the staged and working texts as git objects (`hash-object -w`, no refs, no index) and the card keeps their ids; snapshots git later prunes read "This version is no longer available". Story 4, built after Read the code's story 1.
- Decision: 2026-12-11 — OQ-2 Review grain, by the user: both. Accept or reject the whole file, or each change inside it.
  - No list of changes. At the top of the file view: accept and reject for the whole file.
  - Near them: a "next change" button that jumps to the following change in the file, with accept and reject for that change beside it.
