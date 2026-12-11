---
title: 'Pick up where you left off'
type: feature
ticket: '3'
created: '2026-12-11'
status: built
baseline_revision: '0448030cd19aeff17430fbd11421e06d7b97bb54'
route: full
route_source: auto
risk: medium
review: quick
review_source: ''
lenses_ran: []
review_loop_iteration: 0
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/tickets/epic-ask-and-watch/tickets/story-steer-the-session-plan.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E01-REQ-17, E01-REQ-18, INV-6, OKR-1

**Problem:** When Omnod restarts, every conversation is lost from the phone, although Claude Code saved it. The user cannot go back to one.

**Approach:** Omnod keeps its own small record of the sessions it started, per project, in `~/.local/state/omnod/`. Each session's id comes from the agent's `system init`. After a restart the phone lists them, and tapping one respawns `claude` with `--resume <id>`, which the investigation proved continues the same conversation under the same id. A session the agent no longer has is reported as "This session can't be resumed".

## Boundaries & Constraints

**Always:**
- INV-6: Omnod never reads Claude Code's own session files. They hold account and organisation ids and a `credential` field.
- Omnod never changes the agent's session store. It only passes `--resume <id>`.
- A resumed session follows story 2's rules: allow all off, mode auto, the user's chosen model only from the next turn.
- The state file is written atomically (temp file, then rename), and a corrupt or missing file means an empty list, never a crash.

**Never:**
- Sessions started outside Omnod, such as in a terminal. Listing them would need the agent's files.
- `--continue`, which picks a session the user didn't choose.
- `--fork-session`.
- Deleting or renaming sessions (later).
- Several sessions running at once (E07).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E01-REQ-17 | Record | A session's first `system init` carries `session_id` | Saved for this project with its start time, last-active time and label (see the decisions) | A failed write still lets the session work; it just isn't listed |
| E01-REQ-17 | After restart | Open a project that has saved sessions | Its most recent session resumes by itself with its saved conversation shown; ☰ → Sessions lists all, newest first | An unreadable state file gives an empty list and a fresh session |
| E01-REQ-18 | Resume | Tap a listed session | The current idle session stops; `claude … --resume <id>` spawns in the project; the agent remembers the conversation | Refused while the current one is busy or waiting (story 1's rule) |
| E01-REQ-18 | Gone | `--resume` result `error_during_execution`, "No conversation found with session ID" | "This session can't be resumed" in place of the conversation; the entry is marked gone; the user can start a new session | Not an error card |
| E01-REQ-17 | New session | Pick "New session" | A fresh `claude`, recorded once it reports its id | — |
| INV-6 | Isolation | Any path | Omnod opens no file under `~/.claude/` | — |

**Decisions (the user, 2026-12-11):**
- 1a, the conversation comes back: Omnod saves its own copy of each chat, only the items it already showed (user prompts with attachment names, replies, tool steps, notes, stopped and error lines).
  - It goes in `~/.local/state/omnod/transcripts/<session-id>.json` (mode 0600), written atomically, debounced, and on turn end.
  - Each file is capped (oldest items dropped past about 2,000 items).
  - After a resume, the saved transcript is shown, then the chat continues.
  - This replaces the ticket's "Omnod keeps only session ids". Omnod still never reads the agent's own files.
- 2b, auto-resume: opening a project with no live session resumes its most recent resumable session automatically. If that session is gone, the phone says so and starts a fresh session. ☰ → Sessions lists them all, with "New session" at the top.

</frozen-after-approval>

## Code Map

The Code Maps of the 1.1 and 1.2 plans hold. What changes:

- `server/utils/store.ts` (new):
  - `loadSessions(project)`, `recordSession(project, entry)`, `touch(id)`, `markGone(id)`;
  - the file `~/.local/state/omnod/sessions.json` (`$XDG_STATE_HOME` respected, `OMNOD_STATE_DIR` for tests);
  - capped at 50 sessions per project;
  - atomic write.
- `server/utils/session.ts`:
  - new `resumeId` option, which adds `--resume <id>`;
  - emit `session_id` once from the first `init`;
  - detect "No conversation found" in a result as `gone`.
- `server/utils/normalize.ts`: the `gone` outcome, before the generic error mapping.
- `server/utils/sessions.ts`:
  - `openProject` and `restartSession` as before; new `resumeSession(id)` and `newSession()`;
  - record ids from `init`;
  - `hello` gains `sessions` (the list for the current project) and `sessionId`.
- `server/routes/_ws.ts`: new messages `resume` and `new_session`.
- `app/components/SessionList.vue` (new): `role="list"`; each row has its label, relative time and a "can't be resumed" state; plus a "New session" button.
- `app/app.vue`, `AppMenu.vue`: ☰ gets Sessions, a full-screen list like Projects, with "New session" at the top.
- `test/fake-claude.mjs`: honour `--resume <id>`. A known id replays nothing and answers "banana"; an unknown id prints the real "No conversation found" result and exits 1.

## Tasks & Acceptance

**Execution:**
- [x] `server/utils/store.ts` -- the session record -- E01-REQ-17
- [x] `server/utils/{session,normalize,sessions}.ts`, `server/routes/_ws.ts` -- resume, the gone result, new session -- E01-REQ-18
- [x] `app/**` -- the session list in an empty chat and under ☰ Sessions -- Flow 3
- [x] `test/*` -- the store (atomic, corrupt file, cap), resume args, the gone path, the e2e restart-and-resume flow (start, restart the server, list, resume) and the INV-6 check
- [x] `_bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md` -- Flow 3 and the IA row for Sessions

**Acceptance Criteria:**
- E01-REQ-17: WHEN Omnod is restarted after a session reported its id, the phone shall list that session for its project.
- E01-REQ-18: WHEN the user resumes a listed session and asks about the earlier exchange, the agent shall answer from it.

## Implementation Notes

| Date | Source | Note |
|---|---|---|
| 2026-12-11 | the user (scope addition) | Remember the model per agent. When the CLI confirms a `set_model` the user picked, its value is saved for the agent `claude` in `~/.local/state/omnod/settings.json` (atomic, 0600). Every new or resumed session spawns with `--model <value>`. The agent's model values from initialize are cached beside it: a saved model missing from that list is dropped before spawning; if the live list at initialize lacks it, the saved value is dropped and a quiet `set_model default` returns the session to the default. Allow all is never remembered (INV-2). Tested in `test/resume.test.ts`. |
| 2026-12-11 | the user (scope addition) | Remember the mode as well. The last mode the CLI confirmed after a user's `set_permission_mode` is saved beside the model; new and resumed sessions spawn with `--permission-mode <saved>`. Only auto, default, acceptEdits and plan are honoured; anything else, or nothing saved, means auto. This replaces E01-REQ-11's "auto at every start" with "auto until the user picks another mode". Tested in `test/resume.test.ts`. |
| 2026-12-11 | dev | Checked live (Claude Code 2.1.345, no prompt, no tokens): `--resume <unknown uuid>` prints the plain "No conversation found with session ID" line and the `error_during_execution` result at startup, before any prompt, then exits 1. `normalize` maps any result naming "No conversation found" to `gone` before the signed-out and generic mappings. The session sets `gone`, shows no error card or ended line, and its wire output is dropped; on exit `sessions.ts` marks the entry gone and spawns a fresh session whose only item is the note "This session can't be resumed." (the auto-resume and the tapped-row cases behave the same). Tapping a row already marked gone is refused with the same words. |
| 2026-12-11 | dev | Recording: a fresh session's id comes from its first `system init` (which the CLI sends at the first turn), so it is recorded with its label once the first prompt runs. A resumed session knows its id from the start and reports no new one. `lastActive` is touched at every turn end. Start again resumes the ended session with `--resume` when it had reported an id (review 3); otherwise it is a fresh process under the old chat, and its transcript holds only its own items (`ownFrom`). The WebSocket sends `{t:'sessions', sessions, sessionId}` when the list changes; `hello` carries both too. |
| 2026-12-11 | dev | Transcripts are saved from the session's own items (`ended` lines left out), debounced 1.5 s on item, delta and patch, and at once at turn end and exit. On load each item is vetted by kind and gets a fresh id (`restoreItems`). Dropping a session past the cap of 50 deletes its transcript. All files are 0600 in a 0700 folder; ids must match `^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$` before they become file names. |
| 2026-12-11 | dev | Tests keep all state in temp folders: `test/setup.ts` sets `OMNOD_STATE_DIR` and `FAKE_CLAUDE_SESSIONS` for every run (the built server and the fake inherit them). The INV-6 check is static: no server source names `.claude`, `claude/projects` or `.jsonl`. |
| 2026-12-11 | dev | UI: ☰ gains Sessions (full screen like Projects, `role="list"`, "New session" at the top, the showing session marked `aria-current` and "· showing"). An empty chat lists the other sessions under "Earlier sessions". Rows are disabled with a plain line while Claude works or waits. A resume or new session closes the Sessions screen when the next `hello` arrives. |

## Plan Change Log

## Review Triage Log

### Pass 1 (quick review, from the coordinator), 2026-12-11. Patched 9; finding 8 patched after the user decided plan is never remembered.

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | Any result mentioning "No conversation found" marked the session gone, even a good reply | high | patch | `normalize` now offers `gone` only for an error result (`is_error` or `error_during_execution`) whose `errors` name it, with the ordinary mapping as `fallback`; the session takes it as gone only if it was started with `--resume` and has sent no prompt yet. Tests: normalize cases and "a resumed session whose reply mentions …" in `test/resume.test.ts` (fake prompts `noconv`, `noconv-error`). |
| 2 | `touch` ran on every `busy:false`, so stopping or viewing made a session newest | medium | patch | The session emits `turn_end` only for a result after a prompt; saving and `touch` hang on it. Test: "viewing or stopping a session does not make it the newest". |
| 3 | Start again and reopening a dead session spawned a fresh agent under the old chat | medium | patch | `respawn`: a dead session with an id that is not gone resumes with `--resume <id>` and its own items; one that never reported an id starts fresh as before. Tests: "Start again after a crash resumes …"; the e2e crash test now expects a resumed session. |
| 4 | A prompt sent while a resume starts, which then turns out gone, was lost | low-medium | patch | A resumed session is `starting` until its initialize answer (or refusal); `prompt()` returns false and the WebSocket refuses with `refused:'prompt'`, so the phone puts the text back. `info.starting` disables the prompt bar ("resuming…"). Test: the resume test. |
| 5 | Tapping the showing session left the phone `switching` | low | patch | The current row is disabled in the list, and the server answers a resume of the showing session with a hello. Test: hub peer in "resume and new session are refused while busy …". |
| 6 | A new id mid-run (/clear) recorded a second entry with the old label and all items | low | patch | On an id change after the first, `ownFrom` moves to the prompt in flight; the old id's transcript is saved up to there and the new entry is labelled from that prompt. Test: "a new id mid-run …" (fake `/clear` rotates its id). |
| 7 | Picking `default` saved it and spawned `--model default`; saved models were not vetted | low | patch | `default` saves no model. Saved models must match `^[A-Za-z0-9][\w.:\[\]-]*$` (checked when loading and in `claudeArgs`), else they are dropped. Test: "picking the default model saves no model …". |
| 8 | Plan mode is remembered and sticks | low | patch | The user decided: plan is never remembered. `remember` skips plan and `startSettings` ignores a saved plan; the resume test checks the saved mode stays the last other one. |
| 9 | `stopAll` did not save chats; transcripts were written before the entry existed | low | patch | `stopAll` flushes every saver first; a transcript is written only for ids in the list (resumed, or recorded successfully). Test: "no transcript file for a session that never got into the list". |
| 10 | Saving re-serialised up to 2,000 items every 1.5 s | low | patch | Saves are skipped when nothing changed since the last one; item text is capped at 200,000 characters when saved. No dedicated test (internal). |

## Design Notes

- Investigation (2026-12-11, Claude Code 2.1.345):
  - `--resume <id>` with stream-json keeps the same session id and remembers the conversation ("banana"), but replays none of it on stdout.
  - A missing id prints `No conversation found with session ID: …` on stdout as plain text, then a `result` `error_during_execution` with that text in `errors`, then exits 1.
- Session label: the first user prompt, first line, about 60 characters. Rows show the label and a relative time ("2 h ago").
- Transcript store: `server/utils/store.ts` also handles `saveTranscript(id, items)` and `loadTranscript(id)`. Item ids are renumbered on load, so they never clash with live ids.


## Verification

**Commands:**
- `npm test` -- expected: all pass, including the store, resume and gone tests and the e2e restart flow
- `npm run build` -- expected: succeeds; no `.node` files in `.output`

**Manual checks (if no CLI):**
- On the phone: start a session and ask something. Restart Omnod (I restart the server). The session is listed; resume it and ask "what did I ask before?", and Claude recalls it. A session deleted in Claude Code shows "This session can't be resumed".
