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
companions: []
after: [epic-nod]
refined: false
risk: medium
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
- Parked: maybe block hand edits to a file for a few seconds after the agent last changed it.
