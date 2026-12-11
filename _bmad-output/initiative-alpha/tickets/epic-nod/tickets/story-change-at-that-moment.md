---
id: 4
type: story
title: "Change at that moment"
parent: epic-nod
covers: [E02-REQ-13]
okrs: [OKR-1]
invariants: [INV-7]
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
after: [2]
refined: true
hitl: false
risk: medium
---

# Change at that moment

## Description

When a change card's counts freeze at the turn's end, Omnod also stores the file's staged and working texts as git objects (`git hash-object -w`; no commit, no ref, no index change), and the card keeps their ids. Tapping the card later shows that diff, the one its counts describe, even after the change was accepted or committed. A snapshot git has since pruned reads "This version is no longer available". Cards made before this story keep opening the current diff.

## Requirements

- **E02-REQ-13 — Change at that moment:** WHEN the user taps a frozen change card, the phone shall show the file's diff as it was at that turn's end.

## Invariants & Boundaries

- Binding invariants: `INV-7` (Nothing hidden)
- Must not change: refs, the index or the working tree; only objects are added to `.git`.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E02-REQ-13 | A turn edits `a.ts`; the user commits; then taps the card | The diff that turn made shows, matching the card's counts | Automated + manual on phone |
| E02-REQ-13 | The snapshot object is gone | "This version is no longer available" | Automated |
| E02-REQ-13 | A card from before this story | The current diff, as before | Automated |

Verify: Ask the agent to edit a file, commit, then tap the old card: the diff from that turn shows.

## References

- parent — _bmad-output/initiative-alpha/tickets/epic-nod/epic-nod.md, section Requirements and Notes
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
