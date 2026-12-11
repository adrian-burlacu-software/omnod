---
type: initiative
title: "Omnod alpha"
okrs: [OKR-1]
sources:
  - _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md
  - README.md
companions:
  - _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
risk: high
---

# Omnod alpha

## Description

The user steers their own signed-in Claude Code from the phone's browser: asks, watches it work, answers its permission requests by tap, reviews every change as a live diff, and reads and lightly edits the code. Built from the final [PRD](prd-omnod-alpha/prd-omnod-alpha.md) and the [README](../../README.md).

## Outcome

The user works comfortably with their coding agent from the phone, without opening a terminal, judged after a week of use (OKR-1).

## OKRs

| ID | Measure | Baseline | Passable | Good | Excellent | How Measured | Owning Children |
| --- | --- | --- | --- | --- | --- | --- | --- |
| OKR-1 — Comfortable to work in | The user's judgment after a week of use | Terminal agent on the phone | I finished real tasks through Omnod without needing the terminal | I reached for Omnod by choice during the week | I stopped opening a terminal for agent work on the phone | The user's verdict at the end of the week; no usage log | E01, E02, E03 |

## Capabilities

| ID | Capability / Workstream | Owning Children | OKRs Moved |
| --- | --- | --- | --- |
| CAP-1 — Agent link | Run the user's agents through their structured protocols: sessions, events, permission answers | E01 (Claude Code), E04 (others, later) | OKR-1 |
| CAP-2 — Phone cockpit | Prompt by voice or text with project files attached, live activity, taps for questions and permissions, modes, model, stop, resume, slash commands | E01 | OKR-1 |
| CAP-3 — Change review | A live diff of every change, accept or reject | E02 | OKR-1 |
| CAP-4 — Code reading | Browse, read and lightly edit the project | E03 | OKR-1 |
| CAP-5 — Distribution | npm, `npx omnod`, AUR, launcher entry | E05 (later) | — |
| CAP-6 — Home-screen presence | Status and approvals in the Omarchy shell | E06 (later) | — |
| CAP-7 — Many agents | Several agents at once in clones or worktrees, with working and waiting icons | E07 (later, beta) | OKR-1 |

## Invariants

- **INV-1 — Tap to approve:** IF an agent asks permission, THEN Omnod shall wait for the user's answer.
- **INV-2 — Allow all is a choice:** Omnod shall answer permission requests by itself only when the user turned on "allow all" for that session.
- **INV-3 — Reject means gone:** IF the user rejects a change, THEN Omnod shall restore the affected files to their state before that change.
- **INV-4 — No overwrites:** IF the user and an agent change the same file, THEN Omnod shall keep both changes without silently discarding either.
- **INV-5 — Discover, never install:** Omnod shall never install an agent; it uses only the agents it finds on the machine.
- **INV-6 — Own login:** Omnod shall never read, store or send the credentials of an agent.
- **INV-7 — Nothing hidden:** Omnod shall show every file change in the project in review, whichever agent or tool made it.
- **INV-8 — Local by default:** Omnod shall accept connections only from the same machine unless the user turns on network access.
- **INV-9 — Any Linux:** Omnod shall run on Linux with Node.js on `x86_64` and `aarch64`, with no native modules and no dependency on one distribution.

## Done when

- On the phone, the user asks Claude Code for a change, answers its permission requests by tap, and accepts or rejects the result without a terminal (E01, E02, INV-1).
- A rejected change is gone from the files and an accepted one stays (E02, INV-3, INV-7).
- The user finds, reads and hand-edits any project file from the phone, and the edit appears in review (E03, INV-4).
- After a week of use, the user's verdict on OKR-1 reaches at least Passable.

## Boundaries

- Non-goal: other agents (E04), packaging (E05), the home-screen widget (E06) and several agents at once (E07) are later; the alpha runs from the repository with Claude Code only.
- Non-goal: a hosted service, accounts, a cloud backend, an agent of Omnod's own, API keys, a native Android app, or notifications.
- Non-goal: agent features the agent's protocol lacks; asking about a code selection and attaching files from outside the project come later.
- Touch point: the user's Claude Code CLI and its session store; owner: the agent maker, consumed by E01.
- Touch point: the git working tree; owner: the user, read and restored by E02.
- Touch point: the phone browser, its keyboard and Android dictation; owner: Android, consumed by E01.
- Touch point: the app shell (Nuxt server, WebSocket, localhost binding, project picker, pane layout); owner: E01, reused by E02 and E03.
- Touch point: CodeMirror 6 setup; owner: E02 (merge view), reused by E03.

## References

- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Deferred decisions and risks
- readme — README.md

## Notes

- Open question: OQ-1 Reject without git, for E02 at its start.
- Open question: OQ-2 Review grain (per file or per change inside a file), for E02 at its start.
- Open question: OQ-3 Remote access from another device, for the user before use off the phone.
- Decision: 2026-12-11 — OQ-4 settled by the UX system: _bmad-output/initiative-alpha/ux-system-omnod-alpha/ux-system-omnod-alpha.md.
- Decision: 2026-12-11 — epic split adopted verbatim from the PRD Epic map, in its order, E01 first.
