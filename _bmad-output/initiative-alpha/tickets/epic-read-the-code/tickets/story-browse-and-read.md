---
id: 1
type: story
title: "Browse and read"
parent: epic-read-the-code
covers: [E03-REQ-01, E03-REQ-02, E03-REQ-03]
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

# Browse and read

## Description

On Nod's base, the user opens the Files sheet (from the left edge or ☰ Files), sees the project tree with changed files marked, and taps a file to read it full width in the CodeMirror viewer, with a tab per open file and ‹ back. The story also adds a Vue component test setup, covering the nod bar's next change, and shows a plain message when the Changes list is too big to read.

## Requirements

- **E03-REQ-01 — Project tree:** WHEN the user opens the Files sheet, the phone shall show the project's folders and files, with changed files marked.
- **E03-REQ-02 — Read a file:** WHEN the user taps a file, the phone shall show it at full width with syntax colours.
- **E03-REQ-03 — Tabs:** WHILE files are open, the file view shall keep a tab for each until the user closes it.

## Invariants & Boundaries

- Binding invariants: `INV-7` (Nothing hidden)
- Must not change: the files; reading only.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-01 | Open the Files sheet | The tree shows; changed files carry a dot | Automated + manual on phone |
| E03-REQ-02 | Tap a `.vue` file | It opens full width with syntax colours | Manual on phone |
| E03-REQ-03 | Open two files, close one | One tab is left | Automated |

Verify: Open the Files sheet, tap two files, switch between their tabs, close one.

## References

- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md, section Components
- parent — _bmad-output/initiative-alpha/tickets/epic-read-the-code/epic-read-the-code.md, section Requirements
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E03)
