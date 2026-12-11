---
id: 2
type: story
title: "Nod"
parent: epic-nod
covers: [E02-REQ-05, E02-REQ-06, E02-REQ-07, E02-REQ-08, E02-REQ-09, E02-REQ-10]
okrs: [OKR-1]
invariants: [INV-3, INV-4]
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
after: [1]
refined: true
hitl: false
risk: high
---

# Nod

## Description

On story 1's viewer, the user accepts or rejects a whole file from the top of the view, or steps through its changes with next change and accepts or rejects each. There is no list of changes: whole-file accept and reject sit at the top, with next change and that change's accept and reject beside them. Accepting stages in git; rejecting restores from the staged copy.

## Requirements

- **E02-REQ-05 — Accept a file:** WHEN the user accepts a file, Omnod shall stage the file's current content in git.
- **E02-REQ-06 — Reject a file:** WHEN the user rejects a file, Omnod shall restore the file to its staged content.
- **E02-REQ-07 — Next change:** WHEN the user taps next change, the phone shall move to the file's next unreviewed change.
- **E02-REQ-08 — Accept a change:** WHEN the user accepts one change, Omnod shall stage that change only.
- **E02-REQ-09 — Reject a change:** WHEN the user rejects one change, Omnod shall restore that change only and keep the file's other changes.
- **E02-REQ-10 — Stale diff:** IF the file changed after the phone showed the diff, THEN Omnod shall refuse the accept or reject and refresh the diff.

## Invariants & Boundaries

- Binding invariants: `INV-3` (Reject means gone), `INV-4` (No overwrites)
- Must not change: commits, branches and remotes; committing stays the user's call.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-06 | Reject a whole file | The file matches its staged copy; a new file is deleted | Automated |
| E02-REQ-09 | Reject one of two changes | Only that change is gone | Automated |
| E02-REQ-08 | Accept one change | Only that change is staged | Automated |
| E02-REQ-07 | Tap next change | The view moves to the next unreviewed change | Manual on phone |
| E02-REQ-10 | The agent edits the file after the diff was shown, then the user rejects | Refused; the diff refreshes; nothing is lost | Automated |

Verify: Reject one change of a file with two changes: only that change is gone. Accept the other: it is staged. Reject a whole new file: it is gone.

## References

- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md, section Components
- parent — _bmad-output/initiative-alpha/tickets/epic-nod/epic-nod.md, section Requirements and Notes
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E02)
