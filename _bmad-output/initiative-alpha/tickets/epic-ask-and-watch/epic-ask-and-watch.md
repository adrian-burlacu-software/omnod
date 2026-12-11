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
companions:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
after: []
refined: false
status: done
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
| OKR-1 — Comfortable to work in | The user's judgment after a week of use | Terminal agent on the phone | I finished real tasks through Omnod without needing the terminal | I reached for Omnod by choice during the week | I stopped opening a terminal for agent work on the phone | The user's verdict at the end of the week; no usage log | S1, S2, S3 (judged with the whole alpha) |

## Invariants

- **INV-1 — Tap to approve:** IF an agent asks permission, THEN Omnod shall wait for the user's answer.
- **INV-2 — Allow all is a choice:** Omnod shall answer permission requests by itself only when the user turned on "allow all" for that session.
- **INV-5 — Discover, never install:** Omnod shall never install an agent; it uses only the agents it finds on the machine.
- **INV-6 — Own login:** Omnod shall never read, store or send the credentials of an agent.
- **INV-8 — Local by default:** Omnod shall accept connections only from the same machine unless the user turns on network access.
- **INV-9 — Any Linux:** Omnod shall run on Linux with Node.js on `x86_64` and `aarch64`, with no native modules and no dependency on one distribution.

## Requirements

- **E01-REQ-01 — Find the agent:** WHEN Omnod starts, Omnod shall report whether Claude Code is installed and signed in.
- **E01-REQ-02 — Pick a project:** WHEN the user picks a project folder, Omnod shall start the agent's sessions in that folder.
- **E01-REQ-03 — Run in structured mode:** WHEN the user sends a prompt, the Omnod server shall pass it to the user's Claude Code in its stream-json mode.
- **E01-REQ-04 — Watch live:** WHILE a session works, the phone shall show each reply text and tool step as the agent reports it.
- **E01-REQ-05 — Tap to answer permissions:** WHEN the agent sends a permission request, the phone shall show it with an allow tap and a deny tap.
- **E01-REQ-06 — Answer questions:** WHEN the agent asks the user a question, the phone shall send the user's answer back to the agent.
- **E01-REQ-07 — Agent stopped:** IF the agent process exits during a turn, THEN the phone shall show that the session ended and the agent's last error.
- **E01-REQ-08 — Allow all:** WHILE "allow all" is on for a session, Omnod shall allow that session's permission requests without asking the user.
- **E01-REQ-09 — Type or dictate:** The prompt box shall accept text from the phone's keyboard and from Android dictation.
- **E01-REQ-10 — Attach project files:** WHEN the user attaches a project file to a prompt, Omnod shall send that file with the prompt.
- **E01-REQ-11 — Auto by default:** WHEN a session starts, Omnod shall use the mode the user last picked for that agent, else auto mode.
- **E01-REQ-12 — Switch modes:** WHEN the user picks another mode, Omnod shall switch the session to that mode.
- **E01-REQ-13 — Choose the model:** WHEN the user picks a model, Omnod shall use that model for the session's next turn.
- **E01-REQ-14 — Stop:** WHEN the user taps stop, Omnod shall interrupt the agent's current turn.
- **E01-REQ-15 — Slash commands:** WHEN the user sends a slash command the agent offers, Omnod shall pass it to the agent unchanged.
- **E01-REQ-16 — Working or waiting:** The agents quickview shall show whether the agent is working or waiting for the user.
- **E01-REQ-17 — Sessions survive restart:** WHEN Omnod restarts, Omnod shall list the project's earlier sessions.
- **E01-REQ-18 — Resume:** WHEN the user resumes an earlier session, the agent shall continue that conversation.

## Story Coverage Matrix

| Story | Chunky Vertical Slice | Requirements Covered | Binding Invariants | OKRs Moved |
| --- | --- | --- | --- | --- |
| **Spike** | Prove stream-json, stdio permissions and interrupt under proot on the phone | E01-REQ-03, E01-REQ-05, E01-REQ-14 (protocol only) | INV-6, INV-9 | — |
| **S1** | Ask Claude Code from the phone and tap to approve | E01-REQ-01..07 | INV-1, INV-5, INV-6, INV-8, INV-9 | OKR-1 |
| **S2** | Steer the session: allow all, dictation, attachments, modes, model, stop, slash commands, working/waiting | E01-REQ-08..16 | INV-1, INV-2 | OKR-1 |
| **S3** | Pick up where you left off after a restart | E01-REQ-17, E01-REQ-18 | INV-6 | OKR-1 |

## Done when

- The user asks for a change from the phone by voice or text and sees it through without a terminal.
- A permission request waits for the user's tap unless "allow all" is on for that session (INV-1, INV-2).
- A session survives an Omnod restart and resumes.
- Claude Code's structured mode is proven under proot on the phone before any UI is built.

## Boundaries

- Non-goal: other agents (E04), change review (E02), code browsing (E03).
- Touch point: the user's Claude Code CLI and its session store; owner: Anthropic.
- Touch point: the phone browser, its keyboard and Android dictation; owner: Android.
- Non-goal: browsing the project tree; E01-REQ-10 needs only a file chooser in the prompt box, and E03 owns full browsing.

## References

- parent — _bmad-output/initiative-alpha/initiative-alpha.md, section Capabilities
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Epic map (E01)

## Notes

- Saved from the PRD: command `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio`; plain `child_process`, no `node-pty`; Nuxt with Vue; run Nuxt's production server on the phone.
- Saved from the PRD: alpha agent features are modes (auto default), project file attachments, dictation, stop, resume, model chooser, slash commands.
- Decision: 2026-12-11 — OQ-4 settled: _bmad-output/initiative-alpha/ux-system-omnod-alpha/ux-system-omnod-alpha.md (chat home with change cards, files sheet left, changes sheet right, ☰ menu).
- Parked: a raw output view, maybe; not a hard rule.
- Parked: OKR-1 — judged by the user's verdict after a week with the whole alpha; no requirement or usage log measures it here.
- Decision: 2026-12-11 — story order: the spike, then S1, S2, S3; S2 and S3 build on S1's base.
- Decision: 2026-12-11 — S3 after S2: both change how a session starts and the agents quickview, so they run in sequence.
- Decision: 2026-12-11 — the user chose UX design (OQ-4, panes on a phone) in a fresh chat before story 1's screens; story 1 waits on it.
- Decision: 2026-12-11 — the proot proof is a spike that goes first, so work starts while UX is designed; story 1 builds on its answer.
- Decision: 2026-12-11 — the user kept E01-REQ-07 (show the agent's last error when it exits mid-turn) and E01-REQ-13 (a model change applies from the next turn).
- Decision: 2026-12-11 — the user confirmed sign-in detection through the agent's own response, never credential files.
- Decision: 2026-12-11 — the user chose to remember the mode and model per agent across sessions and restarts; allow all is never remembered (INV-2). E01-REQ-11 now means auto until the user picks another mode; plan is never remembered.
- Decision: 2026-12-11 — no epic PRD: the parent PRD, its saved notes and personal stakes settle how this epic works.
