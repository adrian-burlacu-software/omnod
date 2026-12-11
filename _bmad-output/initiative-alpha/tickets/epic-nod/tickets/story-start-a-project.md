---
id: 3
type: story
title: "Start a project"
parent: epic-nod
covers: [E02-REQ-11, E02-REQ-12]
okrs: [OKR-1]
invariants: []
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
after: [1]
refined: true
hitl: false
risk: low
---

# Start a project

## Description

From the project picker the user creates a new project: Omnod makes the folder, sets up git with no remote, and opens it. A folder without git gets git set up when opened, without asking, and the phone says so in a notice.

## Requirements

- **E02-REQ-11 — New project:** WHEN the user creates a project, Omnod shall create its folder, set up git without a remote, and open it.
- **E02-REQ-12 — Set up git:** IF an opened project is not a git repository, THEN Omnod shall set up git and tell the user.

## Invariants & Boundaries

- Binding invariants: none beyond the initiative's.
- Must not change: existing folders' contents; git setup adds only `.git`.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-11 | Create project "demo" | The folder exists with git and no remote, and it is open | Automated + manual |
| E02-REQ-11 | A name that exists or escapes the projects folder | Refused with a reason | Automated |
| E02-REQ-12 | Open a folder without git | Git is set up with no remote; the phone shows a notice saying so | Automated + manual on phone |

Verify: Create a project, ask the agent to add a file, and see it under review; open a folder without git and see the notice that git was set up.

## References

- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md, section Components
- parent — _bmad-output/initiative-alpha/tickets/epic-nod/epic-nod.md, section Requirements and Notes
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E02)
