---
type: epic
title: "Any agent (later)"
parent: initiative-alpha
covers: [CAP-1]
okrs: []
invariants: [INV-1, INV-2, INV-5, INV-6]
sources:
  - _bmad-output/initiative-alpha/initiative-alpha.md
  - _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md
companions: []
after: [epic-ask-and-watch, epic-nod]
refined: false
risk: medium
---

# Any agent (later)

## Description

One ACP adapter (Copilot CLI, opencode, Cursor, Qwen, Kimi and others) and one Codex JSON-RPC adapter, on E01's adapter shape.

## Outcome

The user runs the ask, watch and nod loop with an agent other than Claude Code.

## Invariants

- **INV-1 — Tap to approve:** IF an agent asks permission, THEN Omnod shall wait for the user's answer.
- **INV-2 — Allow all is a choice:** Omnod shall answer permission requests by itself only when the user turned on "allow all" for that session.
- **INV-5 — Discover, never install:** Omnod shall never install an agent; it uses only the agents it finds on the machine.
- **INV-6 — Own login:** Omnod shall never read, store or send the credentials of an agent.

## Done when

- UJ-1 works with at least one non-Claude agent.

## Boundaries

- Non-goal: installing agents (INV-5).

## References

- parent — _bmad-output/initiative-alpha/initiative-alpha.md, section Capabilities
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E04)

## Notes

- Parked: later; taken up when the Claude Code loop is comfortable.
