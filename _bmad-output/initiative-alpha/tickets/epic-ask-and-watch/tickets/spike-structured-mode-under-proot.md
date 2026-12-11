---
id: 4
type: spike
title: "Structured mode under proot"
parent: epic-ask-and-watch
covers: [E01-REQ-03, E01-REQ-05, E01-REQ-14]
invariants: [INV-6, INV-9]
after: []
refined: true
hitl: false
risk: high
---

# Structured mode under proot

## Description

Can a plain Node.js child process drive the user's signed-in Claude Code in stream-json mode inside Omnihome's proot on the phone: send prompts, read streamed events, answer permission requests over stdio, and interrupt a turn? Story 1 waits on the answer; if the answer is no, the alpha's approach changes before any UI is built.

## Approach

1. Install Node.js on the phone with a single `pacman -S`; never run a full system upgrade.
2. Write one throwaway Node.js script with `child_process`, no `node-pty`, outside the app's code.
3. Run the PRD's command: `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio`.
4. Send one prompt that makes the agent ask to write a file; answer allow, then repeat and answer deny.
5. Start a longer turn and send an interrupt.
6. Record each message shape seen, the Claude Code version tested, and any proot failure.
7. Time box: one sitting. Exit: all four protocol moves work, or the blocker is named.

## Acceptance Criteria

1. **Streamed events:** The script receives reply text and tool steps as separate JSON events while the turn runs.
   Verify: Event log excerpt recorded in this file's Notes.
2. **Permission answers:** An allow lets the write happen; a deny leaves no file.
   Verify: The file exists after allow and is absent after deny.
3. **Interrupt:** An interrupt ends the running turn, and the process accepts a new prompt.
   Verify: Log excerpt in Notes shows the interrupt and the next turn.
4. **Own login:** The script never reads, passes or stores a credential; Claude Code uses its own sign-in.
   Verify: The script's source shows no credential file access or environment key.
5. **Recorded decision:** The result, Claude Code version, and message shapes are written where story 1 links them.
   Verify: This file's Notes, linked from story 1's References.

## References

- parent — _bmad-output/initiative-alpha/tickets/epic-ask-and-watch/epic-ask-and-watch.md, section Requirements
- prd — _bmad-output/initiative-alpha/prd-omnod-alpha/prd-omnod-alpha.md, section Deferred decisions and risks (proot surprises)
- source — https://github.com/SimonSchubert/omalauncher, app/src/main/kotlin/dev/omalauncher/voice/AgentLink.kt

## Notes

- Open question: does `--include-partial-messages` stream token deltas comfortably over proot's pipes, or only whole messages?
