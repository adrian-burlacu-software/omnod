---
type: epic
title: "Home-screen widget (later)"
parent: initiative-alpha
covers: [CAP-6]
okrs: []
invariants: [INV-1, INV-2, INV-8]
sources:
  - _bmad-output/initiative-alpha/initiative-alpha.md
  - _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md
companions: []
after: [epic-ask-and-watch]
refined: false
risk: low
---

# Home-screen widget (later)

## Description

A Quickshell widget for Omarchy and Omnihome showing agent status and permission requests, opening the full view on tap.

## Outcome

The user sees agent status and pending permission requests on the home screen.

## Invariants

- **INV-1 — Tap to approve:** IF an agent asks permission, THEN Omnod shall wait for the user's answer.
- **INV-2 — Allow all is a choice:** Omnod shall answer permission requests by itself only when the user turned on "allow all" for that session.
- **INV-8 — Local by default:** Omnod shall accept connections only from the same machine unless the user turns on network access.

## Done when

- The widget shows a pending permission request and opens the full view on tap.

## Boundaries

- Non-goal: notifications.

## References

- parent — _bmad-output/initiative-alpha/initiative-alpha.md, section Capabilities
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E06)

## Notes

- Parked: later; taken up when the browser loop is comfortable.
