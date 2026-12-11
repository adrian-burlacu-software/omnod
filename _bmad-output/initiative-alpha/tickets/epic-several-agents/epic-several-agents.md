---
type: epic
title: "Several agents at once (later, beta)"
parent: initiative-alpha
covers: [CAP-7]
okrs: [OKR-1]
invariants: [INV-1, INV-2, INV-3, INV-4, INV-7]
sources:
  - _bmad-output/initiative-alpha/initiative-alpha.md
  - _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md
companions: []
after: [epic-ask-and-watch, epic-nod, epic-any-agent]
refined: false
risk: high
---

# Several agents at once (later, beta)

## Description

Several agents run at the same time, each in its own clone or git worktree of one repository, listed together; each shows as a little animated icon that moves while working and stops and glows yellow when idle or waiting.

## Outcome

The user keeps two agents busy from the phone and always knows which one is waiting (OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 — Comfortable to work in | The user's judgment after a week of use | Terminal agent on the phone | I finished real tasks through Omnod without needing the terminal | I reached for Omnod by choice during the week | I stopped opening a terminal for agent work on the phone | The user's verdict at the end of the week; no usage log | — |

## Invariants

- **INV-1 — Tap to approve:** IF an agent asks permission, THEN Omnod shall wait for the user's answer.
- **INV-2 — Allow all is a choice:** Omnod shall answer permission requests by itself only when the user turned on "allow all" for that session.
- **INV-3 — Reject means gone:** IF the user rejects a change, THEN Omnod shall restore the affected files to their state before that change.
- **INV-4 — No overwrites:** IF the user and an agent change the same file, THEN Omnod shall keep both changes without silently discarding either.
- **INV-7 — Nothing hidden:** Omnod shall show every file change in the project in review, whichever agent or tool made it.

## Done when

- The user keeps two agents busy from the phone and always knows which one is waiting.

## Boundaries

- Non-goal: notifications; the user said they "would be horrible".

## References

- parent — _bmad-output/initiative-alpha/initiative-alpha.md, section Capabilities
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E07)

## Notes

- Parked: beta; taken up once one agent is comfortable.
