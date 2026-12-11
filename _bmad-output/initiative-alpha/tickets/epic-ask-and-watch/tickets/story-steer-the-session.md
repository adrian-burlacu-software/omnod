---
id: 2
type: story
title: "Steer the session"
parent: epic-ask-and-watch
covers: [E01-REQ-08, E01-REQ-09, E01-REQ-10, E01-REQ-11, E01-REQ-12, E01-REQ-13, E01-REQ-14, E01-REQ-15, E01-REQ-16]
okrs: [OKR-1]
invariants: [INV-1, INV-2]
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
after: [1]
refined: true
hitl: false
risk: medium
---

# Steer the session

## Description

On story 1's base, the user steers a running session from the phone with allow all, project file attachments, modes, the model chooser, stop and slash commands, and sees whether the agent is working or waiting.

## Requirements

- **E01-REQ-08 — Allow all:** WHILE "allow all" is on for a session, Omnod shall allow that session's permission requests without asking the user.
- **E01-REQ-08 — Off by default:** WHEN a session starts, Omnod shall have "allow all" off.
- **E01-REQ-09 — Type or dictate:** The prompt box shall accept text from the phone's keyboard and from the keyboard's own dictation.
- **E01-REQ-09 — No in-app mic:** The prompt bar shall not show a mic button.
- **E01-REQ-10 — Attach project files:** WHEN the user attaches a project file to a prompt, Omnod shall send that file with the prompt.
- **E01-REQ-10 — Inside the project:** The attachment chooser shall list only files inside the open project.
- **E01-REQ-11 — Auto by default:** WHEN a session starts, Omnod shall put the agent in auto mode.
- **E01-REQ-12 — Switch modes:** WHEN the user picks another mode, Omnod shall switch the session to that mode.
- **E01-REQ-13 — Choose the model:** WHEN the user picks a model, Omnod shall use that model from the session's next turn.
- **E01-REQ-14 — Stop:** WHEN the user taps stop, Omnod shall interrupt the agent's current turn.
- **E01-REQ-15 — Slash commands:** WHEN the user sends a slash command the agent offers, Omnod shall pass it to the agent unchanged.
- **E01-REQ-16 — Working or waiting:** The agents quickview shall show whether the agent is working or waiting for the user.

## Invariants & Boundaries

- Binding invariants: `INV-1` (Tap to approve), `INV-2` (Allow all is a choice)
- Must not change: story 1's permission flow when "allow all" is off.
- Out: code selections and files from outside the project (later).

## Verification

| Case / ID | Input / Condition | Expected Observable Output | Check Method |
| --- | --- | --- | --- |
| E01-REQ-08 | Turn on allow all; ask for a file write | No tap needed; the write happens | Manual on phone |
| E01-REQ-08, INV-2 | New session | Allow all is off; requests wait for a tap | Manual on phone |
| E01-REQ-09 | Dictate a prompt with Android's keyboard | The dictated text is sent | Manual on phone |
| E01-REQ-10 | Attach a project file, ask about it | The agent answers from the file's content | Manual on phone |
| E01-REQ-11, 12 | Start a session, then switch mode | Shows auto first, then the new mode | Manual on phone |
| E01-REQ-13 | Pick another model, send a prompt | The agent reports the chosen model | Manual on phone |
| E01-REQ-14 | Tap stop during a long turn | The turn ends; a new prompt works | Manual on phone |
| E01-REQ-15 | Send a slash command the agent lists | The agent runs it | Manual on phone |
| E01-REQ-16 | Watch during and after a turn | Shows working, then waiting | Manual on phone |

Verify: On the phone, dictate a prompt with a file attached, switch the mode and model, stop a turn midway, run a slash command, and watch the working/waiting state change.

## References

- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md#component-patterns, #interaction-rules, #accessibility-floor
- design — _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md, section Components
- parent — _bmad-output/initiative-alpha/tickets/epic-ask-and-watch/epic-ask-and-watch.md, section Requirements
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Scope and non-goals (Feature parity)

## Notes

- Decision: 2026-12-11 — the agents quickview is a pop-over from the header's agent icon (UX system, Information architecture).
- Decision: 2026-12-11 — the user dropped the in-app mic: Android keyboards already dictate, and the prompt bar needs every bit of width. E01-REQ-09 is met by the keyboard's dictation; no speech recognition in Omnod.
