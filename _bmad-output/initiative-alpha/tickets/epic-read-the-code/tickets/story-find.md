---
id: 2
type: story
title: "Find"
parent: epic-read-the-code
covers: [E03-REQ-04, E03-REQ-05]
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

# Find

## Description

On story 1's viewer, the user finds a file by typing part of its name, or searches the project's text and taps a result to open the file at that line.

## Requirements

- **E03-REQ-04 — Find a file:** WHEN the user types part of a file name, the phone shall list the matching project files.
- **E03-REQ-05 — Search text:** WHEN the user searches for text, the phone shall list the matching lines.
- **E03-REQ-05 — Jump to a line:** WHEN the user taps a search result, the phone shall open the file at that line.

## Invariants & Boundaries

- Binding invariants: none beyond the initiative's.
- Must not change: the files; reading only.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-04 | Type `nodb` | `NodBar.vue` is listed | Automated |
| E03-REQ-05 | Search `freezeChanges` | The matching lines are listed; a tap opens the file at that line | Automated + manual on phone |

Verify: Find a file by part of its name, search a word, and tap a result to land on its line.

## References

- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md, section Components
- parent — _bmad-output/initiative-alpha/tickets/epic-read-the-code/epic-read-the-code.md, section Requirements
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E03)
