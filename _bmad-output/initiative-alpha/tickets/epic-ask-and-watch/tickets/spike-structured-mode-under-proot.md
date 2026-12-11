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

### Spike result (2026-12-11)

**Verdict:** the stream-json protocol works under proot over plain pipes (no pty): all four moves pass. **Node.js is blocked:** `pacman -S nodejs` installed nodejs 26.15.0-1, but it links `libcrypto.so.4`/`libssl.so.4` (OpenSSL 4) and the guest has openssl 3.6.4; `node` fails to start. Upgrading openssl is a guarded upgrade, so it was not done. The test therefore ran with a Python 3.14.7 stdlib `subprocess` harness (same pipe model as Node `child_process.spawn`). Script: `/tmp/claude-1000/-home-omarchy/e61788fd-8318-4435-83fd-08d3a062ec4e/scratchpad/spike/spike.py`; full log `events.jsonl` beside it (123 events, about 10 s, about $0.002 on haiku).

Versions: Claude Code 2.1.345 (native aarch64 ELF); Node.js 26.15.0 (unusable); Python 3.14.7.
Command: `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio --model haiku --tools Write,Bash --max-budget-usd 0.50 --no-session-persistence --strict-mcp-config --setting-sources project` (default permission mode; user settings excluded so no allow rule skips the prompt).

| AC | Result |
|---|---|
| 1 Streamed events | Pass (protocol): `stream_event` text deltas, `content_block_start` tool_use, whole `assistant` messages, separately |
| 2 Permission answers | Pass: allow, then `hello.txt` exists; deny, then `denied.txt` absent |
| 3 Interrupt | Pass: turn ended in 0.2 s, next prompt answered `ok` in the same process |
| 4 Own login | Pass: the script inherits env unchanged, reads no files besides its own log, sets no key |
| 5 Recorded | Pass (this section). Node itself: **blocked**, see above |

Message shapes (trimmed):
- out `{"type":"control_request","request_id":"init","request":{"subtype":"initialize"}}` → in `{"type":"control_response","response":{"subtype":"success","request_id":"init","response":{"commands":[...]...}}}` (arrives before any prompt is processed)
- init `{"type":"system","subtype":"init","cwd":"…/project","session_id":"68c3…","tools":["Bash","Write"],"model":"claude-haiku-5-5","permissionMode":"default","slash_commands":[…]}` (repeats at the start of every turn, followed by `{"type":"system","subtype":"status","status":"requesting"}`)
- prompt out `{"type":"user","message":{"role":"user","content":"Use the Write tool to create hello.txt containing hi. Nothing else."}}`
- text delta `{"type":"stream_event","event":{"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"ing `hi` in the project"}},"session_id":"…","parent_tool_use_id":null,"uuid":"…"}`
- tool step `{"type":"stream_event","event":{"type":"content_block_start","content_block":{"type":"tool_use","id":"toolu_01RF…","name":"Write","input":{}}}}`, then `{"type":"assistant","message":{"content":[{"type":"tool_use","name":"Write","input":{"file_path":"…/hello.txt","content":"hi"}}]}}`
- permission `{"type":"control_request","request_id":"a23ef251-…","request":{"subtype":"can_use_tool","tool_name":"Write","display_name":"Write","input":{"file_path":"…/hello.txt","content":"hi"},"description":"hello.txt","permission_suggestions":[{"type":"setMode","mode":"acceptEdits","destination":"session"}],"tool_use_id":"toolu_01RF…"}}`
- allow out `{"type":"control_response","response":{"subtype":"success","request_id":"a23ef251-…","response":{"behavior":"allow","updatedInput":{"file_path":"…/hello.txt","content":"hi"}}}}`
- deny out `{"type":"control_response","response":{"subtype":"success","request_id":"cc7085f1-…","response":{"behavior":"deny","message":"The user said no to this."}}}` → in `{"type":"user","message":{"content":[{"type":"tool_result","content":"The user said no to this.","is_error":true,"tool_use_id":"toolu_01LP…"}]}}`
- interrupt out `{"type":"control_request","request_id":"stop1","request":{"subtype":"interrupt"}}` → in `{"type":"control_response","response":{"subtype":"success","request_id":"stop1","response":{"still_queued":[]}}}`, then `{"type":"user","message":{"content":[{"type":"text","text":"[Request interrupted by user]"}]}}`
- result `{"type":"result","subtype":"success","is_error":false,"result":"ok","num_turns":1,"stop_reason":"end_turn","total_cost_usd":0.00199,"session_id":"…"}`; after an interrupt: `"subtype":"error_during_execution","is_error":true,"result":null,"stop_reason":null`. Story 1 must show that as "stopped", not as an error. `total_cost_usd` is cumulative for the process.
- Also seen: `rate_limit_event` (plan utilisation windows), `message_start`/`message_delta`/`message_stop`, `input_json_delta` stream events.

Proot quirks: none in the protocol itself. Pipes, line buffering, control messages and the interrupt all behaved normally. The only blocker is packaging: Arch ARM's current nodejs needs OpenSSL 4, which the pinned guest cannot install without an upgrade. Options for story 1: approve an openssl upgrade (risk: the guarded image), use a static or official Node build in `~/.local/bin`, or write the bridge in another runtime (Python stdlib works as shown).

Open question answer: yes, real token deltas stream over proot's pipes. They arrived as 7 to 13 `text_delta` events per reply, a few words each, spaced 10 to 70 ms apart (example: 0.15 s from first to last delta for a short reply), not as one whole message. Deltas already in flight still arrive for about 0.15 s after the interrupt is sent.
- Decision: 2026-12-11 — Node.js runs on the phone from the official nodejs.org linux-arm64 build (v26.15.0, bundled OpenSSL) in `~/.local/lib/node`, linked into `~/.local/bin`; Arch's `nodejs` package needs OpenSSL 4 and was removed.

### Node rerun (2026-12-11)

Same four checks, ported to Node with only `node:child_process` `spawn` (pipes, no pty) and `node:readline`; same command, haiku, $0.50 cap. Script `/tmp/claude-1000/-home-omarchy/e61788fd-8318-4435-83fd-08d3a062ec4e/scratchpad/spike/spike.mjs`, log `node-run/events.jsonl` beside it (110 events in, 9.5 s, $0.0015). Versions: Node.js v26.15.0 (nodejs.org build in `~/.local/bin`), Claude Code 2.1.345.

| Check | Result |
|---|---|
| 1 Streamed events | Pass: `text_delta` stream events and `content_block_start` tool_use arrive separately from whole `assistant` messages |
| 2 Permission answers | Pass: allow, then `hello.txt` exists; deny, then `denied.txt` absent |
| 3 Interrupt | Pass: `control_response` 0.03 s after the interrupt, result `error_during_execution`; next prompt answered `ok` in the same process |
| 4 Own login | Pass: env inherited unchanged, no key set, no files read |

Differences from Python: none in the protocol or message shapes. Node starts and runs fine from the official build. Delta batching varies run to run (the first reply's four deltas landed within 10 ms); about 10 in-flight deltas still arrived after the interrupt before it took effect.
