---
id: 3
type: story
title: "Pick up where you left off"
parent: epic-ask-and-watch
covers: [E01-REQ-17, E01-REQ-18]
okrs: [OKR-1]
invariants: [INV-6]
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
after: [1, 2]
refined: true
hitl: false
risk: medium
---

# Pick up where you left off

## Description

On story 1's base, after Omnod restarts, the user sees the project's earlier sessions and resumes one, and the agent continues that conversation.

## Requirements

- **E01-REQ-17 — Sessions survive restart:** WHEN Omnod restarts, Omnod shall list the project's earlier sessions.
- **E01-REQ-18 — Resume:** WHEN the user resumes an earlier session, the agent shall continue that conversation.
- **E01-REQ-18 — Gone session:** IF the agent no longer has a listed session, THEN the phone shall say it cannot be resumed.

## Invariants & Boundaries

- Binding invariants: `INV-6` (Own login)
- Must not change: the agent's own session store; Omnod keeps only session ids.

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-17 | Start a session, restart Omnod | The session is listed | Manual on phone |
| E01-REQ-18 | Resume it; ask "what did I ask before?" | The agent recalls the earlier prompt | Manual on phone |
| E01-REQ-18 | The agent's session was deleted | Phone says it cannot be resumed | Manual |

Verify: Start a session, restart Omnod, resume the session, and ask about the earlier exchange; the agent remembers it.

## References

- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md#state-patterns, #key-flows
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md, section Components
- parent — _bmad-output/initiative-alpha/tickets/epic-ask-and-watch/epic-ask-and-watch.md, section Requirements
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Deferred decisions and risks (Resume after restart)
