---
id: 3
type: story
title: "Fix by hand"
parent: epic-read-the-code
covers: [E03-REQ-06, E03-REQ-07, E03-REQ-08]
okrs: [OKR-1]
invariants: [INV-4, INV-7]
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
after: [1]
refined: true
hitl: false
risk: high
---

# Fix by hand

## Description

On story 1's viewer, the user edits a file and saves it. The hand edit shows in Changes like any other change. If the agent changed the file meanwhile, the save is refused and both versions are shown, so neither is lost.

## Requirements

- **E03-REQ-06 — Edit and save:** WHEN the user edits a file and saves, Omnod shall write the file.
- **E03-REQ-07 — Hand edits in review:** WHEN the user saves a hand edit, the phone shall show it in Changes like any other change.
- **E03-REQ-08 — Both edits survive:** IF the agent changed the file after the user started editing, THEN Omnod shall refuse the save and show both versions without discarding either.

## Invariants & Boundaries

- Binding invariants: `INV-4` (No overwrites), `INV-7` (Nothing hidden)
- Must not change: the git index; saving writes only the working file.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E03-REQ-06 | Edit and save | The file on disk has the edit | Automated |
| E03-REQ-07 | Save a hand edit | It appears in Changes | Automated + manual on phone |
| E03-REQ-08 | The agent writes the file while the user edits, then the user saves | The save is refused; both versions are shown; nothing is lost | Automated |

Verify: Edit a file and save; see it in Changes. Have the agent change it while editing; the save is refused and both versions are kept.

## References

- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md, section Components
- parent — _bmad-output/initiative-alpha/tickets/epic-read-the-code/epic-read-the-code.md, section Requirements
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E03)

## Notes

- Decision (the user, 2026-12-12): tell the agent about hand edits only while it is working: once the user's saves have been quiet for about 10 s mid-turn, send the agent a short note naming the edited files; if the agent is idle, the note waits and goes with the user's next message. Never starts a turn by itself.
