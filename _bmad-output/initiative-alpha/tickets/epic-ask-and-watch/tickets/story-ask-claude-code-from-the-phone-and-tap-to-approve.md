---
id: 1
type: story
title: "Ask Claude Code from the phone and tap to approve"
parent: epic-ask-and-watch
covers: [E01-REQ-01, E01-REQ-02, E01-REQ-03, E01-REQ-04, E01-REQ-05, E01-REQ-06, E01-REQ-07]
okrs: [OKR-1]
invariants: [INV-1, INV-5, INV-6, INV-8, INV-9]
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/wireframes/panes.html
after: [4]
refined: true
hitl: false
risk: high
---

# Ask Claude Code from the phone and tap to approve

## Description

On the spike's proven protocol, from the phone's browser the user picks a project, asks for a change, watches it live and answers permission requests by tap. It builds the app's base (Nuxt server, WebSocket, project picker, pane layout) that stories 2 and 3 and epics Nod and Read the code reuse.

## Requirements

- **E01-REQ-01 — Find the agent:** WHEN Omnod starts, Omnod shall show whether Claude Code is installed.
- **E01-REQ-01 — Not signed in:** IF Claude Code reports that it is not signed in, THEN the phone shall tell the user to sign in through Claude Code itself.
- **E01-REQ-01 — Not installed:** IF Claude Code is not found, THEN the phone shall say so without offering to install it.
- **E01-REQ-02 — Pick a project:** WHEN the user picks a project folder, Omnod shall start the agent's session in that folder.
- **E01-REQ-03 — Run in structured mode:** WHEN the user sends a prompt, the Omnod server shall pass it to Claude Code in its stream-json mode.
- **E01-REQ-04 — Watch live:** WHILE a session works, the phone shall show each reply text as the agent streams it.
- **E01-REQ-04 — Tool steps:** WHILE a session works, the phone shall show each tool step the agent reports.
- **E01-REQ-05 — Permission tap:** WHEN the agent sends a permission request, the phone shall show it with an allow tap and a deny tap.
- **E01-REQ-05 — Answer relayed:** WHEN the user taps allow or deny, the Omnod server shall send that answer to the agent.
- **E01-REQ-06 — Answer questions:** WHEN the agent asks the user a question, the phone shall send the user's answer back to the agent.
- **E01-REQ-07 — Agent stopped:** IF the agent process exits during a turn, THEN the phone shall show that the session ended with the agent's last error.
- **INV-8 — Local only:** The Omnod server shall listen only on the loopback address.

## Invariants & Boundaries

- Binding invariants: `INV-1` (Tap to approve), `INV-5` (Discover, never install), `INV-6` (Own login), `INV-8` (Local by default), `INV-9` (Any Linux)
- Must not change: Claude Code's own settings, sessions or credentials.
- Out: modes, model, stop, allow all, attachments (story 2); resume (story 3); diffs (Nod).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-01 | Claude Code on PATH and signed in | Phone shows it as available | Manual on phone |
| E01-REQ-01 | Claude Code removed from PATH | Phone says not found; no install offer | Manual, PATH edited |
| E01-REQ-02, 03, 04 | Pick a project, ask "list the files here" | Reply streams in; the tool step shows | Manual on phone |
| E01-REQ-05, INV-1 | In a mode that asks, ask it to create a file; tap allow | Request waits until the tap; file exists | Manual on phone |
| E01-REQ-05 | Same, tap deny | No file is written | Manual on phone |
| E01-REQ-06 | Agent asks a question | The typed answer reaches the agent and it continues | Manual on phone |
| E01-REQ-07 | Kill the agent process mid-turn | Phone shows the session ended with an error | Manual, `kill <pid>` |
| INV-8 | Connect from another device on the network | Connection refused | Manual |
| INV-9 | Install dependencies on aarch64 | No native module builds | `npm ls` review |

Verify: On the phone, in a mode that asks before edits, ask Claude Code to create a file; allow its write by tap and the file exists; deny it and nothing is written.

## References

- parent — _bmad-output/initiative-alpha/tickets/epic-ask-and-watch/epic-ask-and-watch.md, section Requirements
- spike — _bmad-output/initiative-alpha/tickets/epic-ask-and-watch/tickets/spike-structured-mode-under-proot.md, section Notes
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Journeys (UJ-1)
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md, sections Colors and Components
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md#information-architecture, #state-patterns, #interaction-rules, #accessibility-floor, #key-flows
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/wireframes/panes.html, option E

## Notes

- Decision: 2026-12-11 — OQ-4 settled by the UX system (ux-system-omnod-alpha); story 1 builds Chat, the header, the prompt bar, permission/question and error cards, and the project picker from it.
- High risk; one check beyond the criteria: run the production build on the phone, not the dev server, and confirm the desktop stays responsive.
- Decision: 2026-12-11 — from the spike: an interrupted turn ends with an `error_during_execution` result; the phone shows it as stopped, not as a failure.
- Decision: 2026-12-11 — from the Node spike rerun: a few streamed words already in flight still arrive just after an interrupt; the phone shows them before the stopped line rather than dropping them.
