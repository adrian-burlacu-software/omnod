---
id: 1
type: story
title: "Watch the changes"
parent: epic-nod
covers: [E02-REQ-01, E02-REQ-02, E02-REQ-03, E02-REQ-04]
okrs: [OKR-1]
invariants: [INV-7]
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
after: []
refined: true
hitl: false
risk: medium
---

# Watch the changes

## Description

On Ask and watch's base, the user sees every changed file in the project, from the agent, by hand or from outside Omnod, and taps one to watch its diff update live. It sets up the CodeMirror 6 viewer (`@codemirror/merge`) that Read the code reuses.

## Requirements

- **E02-REQ-01 — Changed files:** WHILE a project is open, the phone shall list every file whose content differs from git's staged copy, new files included.
- **E02-REQ-02 — Outside changes:** WHEN a file changes outside Omnod, the phone shall show the change without a reload.
- **E02-REQ-03 — Live diff:** WHILE the user views a changed file, the phone shall show its diff and update it as the file changes.
- **E02-REQ-04 — Readable code:** The file view shall show code with syntax colours at the phone's width.

## Invariants & Boundaries

- Binding invariants: `INV-7` (Nothing hidden)
- Must not change: the git index or the files; this story only reads.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-01 | The agent edits a file and creates another | Both are listed as changed | Automated + manual on phone |
| E02-REQ-02 | Edit a file in a terminal | It appears without a reload | Manual on phone |
| E02-REQ-03 | View a file while the agent edits it | The diff grows as it writes | Manual on phone |
| E02-REQ-04 | Open a `.ts` file | Code shows with syntax colours, no sideways scroll for the page | Manual on phone |

Verify: Ask the agent to edit a file and watch its diff grow live; edit another file in a terminal and it appears without a reload.

## References

- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md, section Components
- parent — _bmad-output/initiative-alpha/tickets/epic-nod/epic-nod.md, section Requirements and Notes
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E02)
