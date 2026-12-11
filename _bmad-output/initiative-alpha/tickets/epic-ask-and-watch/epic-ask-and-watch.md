---
type: epic
title: "Ask and watch"
parent: initiative-alpha
covers: [CAP-1, CAP-2]
okrs: [OKR-1]
invariants: [INV-1, INV-2, INV-5, INV-6, INV-8, INV-9]
sources:
  - _bmad-output/initiative-alpha/initiative-alpha.md
  - _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md
companions: []
after: []
refined: false
risk: high
---

# Ask and watch

## Description

The Omnod server runs the user's own Claude Code in its structured mode, and the phone shows its work live and turns its questions and permission requests into taps. This epic also builds the app's base that every later epic reuses: the Nuxt server, the WebSocket, the localhost binding, the project picker and the pane layout.

## Outcome

The user asks Claude Code for a change from the phone and sees it through without touching a terminal (OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Stories |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 — Comfortable to work in | The user's judgment after a week of use | Terminal agent on the phone | I finished real tasks through Omnod without needing the terminal | I reached for Omnod by choice during the week | I stopped opening a terminal for agent work on the phone | The user's verdict at the end of the week; no usage log | — |

## Invariants

- **INV-1 — Tap to approve:** IF an agent asks permission, THEN Omnod shall wait for the user's answer.
- **INV-2 — Allow all is a choice:** Omnod shall answer permission requests by itself only when the user turned on "allow all" for that session.
- **INV-5 — Discover, never install:** Omnod shall never install an agent; it uses only the agents it finds on the machine.
- **INV-6 — Own login:** Omnod shall never read, store or send the credentials of an agent.
- **INV-8 — Local by default:** Omnod shall accept connections only from the same machine unless the user turns on network access.
- **INV-9 — Any Linux:** Omnod shall run on Linux with Node.js on `x86_64` and `aarch64`, with no native modules and no dependency on one distribution.

## Done when

- The user asks for a change from the phone by voice or text and sees it through without a terminal.
- A permission request waits for the user's tap unless "allow all" is on for that session (INV-1, INV-2).
- A session survives an Omnod restart and resumes.
- Claude Code's structured mode is proven under proot on the phone before any UI is built.

## Boundaries

- Non-goal: other agents (E04), change review (E02), code browsing (E03).
- Touch point: the user's Claude Code CLI and its session store; owner: Anthropic.
- Touch point: the phone browser, its keyboard and Android dictation; owner: Android.

## References

- parent — _bmad-output/initiative-alpha/initiative-alpha.md, section Capabilities
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E01)

## Notes

- Saved from the PRD: command `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio`; plain `child_process`, no `node-pty`; Nuxt with Vue; run Nuxt's production server on the phone.
- Saved from the PRD: alpha agent features are modes (auto default), project file attachments, dictation, stop, resume, model chooser, slash commands.
- Open question: OQ-4 Panes on a phone, settled by UX design before this epic's interface.
- Parked: a raw output view, maybe; not a hard rule.
