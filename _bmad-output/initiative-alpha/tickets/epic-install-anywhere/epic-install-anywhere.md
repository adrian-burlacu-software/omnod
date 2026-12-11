---
type: epic
title: "Install anywhere (later)"
parent: initiative-alpha
covers: [CAP-5]
okrs: []
invariants: [INV-5, INV-9]
sources:
  - _bmad-output/initiative-alpha/initiative-alpha.md
  - _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md
companions: []
after: [epic-read-the-code]
refined: false
risk: low
---

# Install anywhere (later)

## Description

`npx omnod`, an npm package, an AUR package and a launcher entry.

## Outcome

Someone other than the user installs Omnod on a fresh Linux machine with one command.

## Invariants

- **INV-5 — Discover, never install:** Omnod shall never install an agent; it uses only the agents it finds on the machine.
- **INV-9 — Any Linux:** Omnod shall run on Linux with Node.js on `x86_64` and `aarch64`, with no native modules and no dependency on one distribution.

## Done when

- Omnod installs on a fresh Linux machine with one command.

## Boundaries

- Non-goal: a native Android app or a hosted service.

## References

- parent — _bmad-output/initiative-alpha/initiative-alpha.md, section Capabilities
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E05)

## Notes

- Parked: later; taken up when someone other than the user wants to try it.
