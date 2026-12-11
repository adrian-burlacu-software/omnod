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
companions: []
after: [epic-ask-and-watch]
refined: false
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
- Open question: OQ-1 Reject without git, at the start of this epic.
- Decision: 2026-12-11 — the user added starting a new project to this epic: a new project folder from the project picker. Whether Omnod also runs `git init` in it depends on OQ-1.
- Open question: OQ-2 Review grain, per file or per change inside a file, at the start of this epic.
