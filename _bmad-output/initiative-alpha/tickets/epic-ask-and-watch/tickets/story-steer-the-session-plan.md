---
title: 'Steer the session'
type: feature
ticket: '2'
created: '2026-12-11'
status: built
baseline_revision: 'b725ba46a06713b6573ff9e739f2299d57f282f7'
route: full
route_source: auto
risk: high
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
  - _bmad-output/initiative-alpha/tickets/epic-ask-and-watch/tickets/story-ask-claude-code-from-the-phone-and-tap-to-approve-plan.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E01-REQ-08, E01-REQ-09, E01-REQ-10, E01-REQ-11, E01-REQ-12, E01-REQ-13, E01-REQ-14, E01-REQ-15, E01-REQ-16, INV-1, INV-2, OKR-1

**Problem:** Story 1 can ask and approve, but the user cannot steer a running session from the phone. Missing are mode, model, stop, allow all, attachments, slash commands, and a view of whether the agent is working or waiting.

**Approach:** Tapping the header's agent icon opens a pop-over: state, mode, model, an "allow all" switch and Stop. The server drives Claude Code with the spike-proven control requests (`set_permission_mode`, `set_model`, `interrupt`) and spawns it with `--permission-mode auto`. The prompt bar gains attachments and slash-command suggestions without adding width. Dictation is left to the keyboard.

## Boundaries & Constraints

**Always:**
- INV-1: with "allow all" off, every permission request waits for a tap. Story 1's flow is unchanged.
- INV-2: "allow all" is off when a session starts (and after Start again). While it's on, only `can_use_tool` permission requests are auto-allowed, never `AskUserQuestion`, and each leaves an `allowed: …` step line.
- INV-6: from the initialize response keep only `commands`, `models` and `current_permission_mode`; drop `account`, `stored_login_organization_uuid` and everything else unread.
- Attachments: only regular files whose realpath is inside the open project's realpath. Text only, capped in size. Symlinks out of the project are refused.
- Slash commands go to the agent unchanged, as the prompt text.

**Never:**
- An in-app mic or speech recognition (the user's decision, 2026-12-11).
- Resume or session lists (1.3).
- Files from outside the project, or code selections (later).
- A Files sheet or browsing (E03).
- Offering `bypassPermissions` or `dontAsk` in the mode list.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E01-REQ-11 | Session starts | Spawn | Started with `--permission-mode auto`; the pop-over shows `auto` | If the CLI reports another mode, show what it reports |
| E01-REQ-12 | Switch mode | User picks plan | `set_permission_mode` sent; the pop-over shows plan once the CLI confirms | A CLI error leaves the old mode and shows a plain note |
| E01-REQ-13 | Pick model | User picks haiku | `set_model` sent; the next turn's `system init` reports that model | Error: the old model stays, plus a note |
| E01-REQ-14 | Stop | Tap Stop during a turn | `interrupt()`; late deltas, then a quiet `stopped` line; a new prompt works | Stop is hidden or disabled while idle |
| E01-REQ-08, INV-2 | Allow all on | `can_use_tool` Write | Allowed without a card; step `allowed: Write hello.txt` | — |
| INV-2 | New session or Start again | — | Allow all is off; requests show cards | — |
| INV-2 | Question while allow all is on | `AskUserQuestion` | Still a question card | — |
| E01-REQ-10 | Attach a project file | Pick `src/app.vue`, ask | File content goes with the prompt; the user message shows the attachment chip | Over the cap or binary: refused with a plain message |
| E01-REQ-10 | Path escape | `../../etc/passwd` or a symlink out | Refused | — |
| E01-REQ-15 | Slash command | Text starting `/` | Suggestions from the agent's command list; sent unchanged | An unknown command is still sent unchanged |
| E01-REQ-16 | Working or waiting | During and after a turn | Pop-over and icon say working, then waiting, then idle | — |
| E01-REQ-09 | Dictation | Keyboard dictation into the box | Text sends like typed text; no mic button | — |
| INV-6 | Init response | Has `account` | Not stored, sent or logged | — |

**Decisions (the user, 2026-12-11):**
- Stop: the ↑ send button turns into ■ Stop (accessible name "Stop") while Claude works. The pop-over keeps its own Stop.
- Attach: type `@` in the prompt to pick from a filtered list of project files, which become chips. No 📎 button.
- Modes offered: auto, ask, accept edits, plan. Never `bypassPermissions` or `dontAsk`.

</frozen-after-approval>

## Code Map

Story 1's Code Map in its plan (in `context:`) holds. What changes:

- `server/utils/normalize.ts`: map `control_response` for `request_id` `init` to `{type:'init_info', commands, models, mode}`, keeping only those fields. Map other control responses to `{type:'control_result', requestId, ok, error}`. Commands: `{name, description, argumentHint}`. Models: `{value, displayName, description}`.
- `server/utils/session.ts`:
  - add `--permission-mode auto` to the spawn args;
  - new state: `mode`, `model`, `commands`, `models`, `allowAll` (false), the existing `interrupting`;
  - new methods: `setMode()` and `setModel()` send control requests with unique ids and apply on success; `setAllowAll()`;
  - the permission event auto-answers when `allowAll` is on;
  - `prompt(text, attachments)` builds content blocks;
  - `snapshot()` adds the session info;
  - new wire events: `info` (mode, model, allowAll, commands, models) and `note`.
- `server/utils/attach.ts` (new):
  - `listProjectFiles(root)`: `git ls-files` via spawn with args if it's a git repo, otherwise a bounded walk that skips `.git`, `node_modules` and dot-dirs; at most 5000 entries.
  - `readAttachment(root, rel)`: realpath containment, regular file, 256 KB cap, refuses NUL bytes.
- `server/api/files.get.ts` (new): the current project's file list, used by the chooser.
- `server/routes/_ws.ts`: new messages `mode`, `model`, `allow_all`, `stop`, and `prompt` with `attachments: string[]` (relative paths).
- `app/components/AgentPopover.vue` (new): `role="dialog"`, focus moves in and returns on close, Android back closes it. Rows: state in words, Mode select, Model select, Allow all switch, Stop button.
- `app/components/AgentIcon.vue` / `AppHeader.vue`: the icon becomes a button (`aria-expanded`) that opens the pop-over. The pop-over and the ☰ menu close each other.
- `app/components/PromptBar.vue`: attachment chips above the field, the `@` file picker, slash suggestions in a list above the bar (`role="listbox"`) when the text starts with `/`, and send ↔ ■ Stop while busy.
- `app/composables/useOmnod.ts`: hold `info`, plus new send helpers.
- `test/fake-claude.mjs`: answers `initialize` (with a fake `account` to prove it's dropped), `set_permission_mode`, `set_model` and `interrupt`.

## Tasks & Acceptance

**Execution:**
- [x] `server/utils/normalize.ts`, `session.ts` -- init info, mode, model, allow all, attachments in prompt content -- the protocol side, unit-tested with the fake
- [x] `server/utils/attach.ts`, `server/api/files.get.ts` -- project file list and safe read -- E01-REQ-10 containment
- [x] `server/routes/_ws.ts`, `server/utils/sessions.ts` -- new messages; allow all reset on spawn -- relay
- [x] `app/**` -- agent pop-over, prompt bar chips, chooser, slash suggestions, stop -- per the design docs
- [x] `test/*` -- every matrix row, including the path escape, allow all off at start and questions never auto-answered
- [x] `_bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md` -- record the decisions (send becomes Stop while busy, `@` attaches, four modes)

**Acceptance Criteria:**
- E01-REQ-16: WHILE a permission or question card is pending, the agent icon shall be still and its accessible name shall say "waiting for you".
- INV-2: WHEN allow all is turned on, the pop-over shall show it as on until the session ends or the user turns it off.
- Accessibility: The pop-over, the selects, the switch, chips and suggestions shall have accessible names and keyboard or tap operation of at least 44 px.

## Implementation Notes

| Date | Source | Note |
|---|---|---|
| 2026-12-11 | the user (scope addition) | `@` suggestions list the project's git-changed files first (modified, added, untracked from `git status --porcelain -z --untracked-files=all`, spawned with arguments, no shell; paths made relative to the project via `git rev-parse --show-prefix`; deleted and out-of-project paths dropped), then the rest. Outside a git repo the walk's plain order. The same containment rules apply when a picked file is read. `/api/files` returns `{files, changed, truncated}`; changed files carry a "· changed" mark in the list. Tested in `test/attach.test.ts`. |
| 2026-12-11 | the user (bug) | Full-screen gap above the keyboard: `.promptbar` padded its bottom with `env(safe-area-inset-bottom)`, which Android keeps reporting while the keyboard covers the gesture bar. Fix: `.promptbar:focus-within { padding-bottom: var(--s2) }`; the inset padding stays while the keyboard is closed. Nothing else adds bottom space: `.shell` is `100dvh` with `interactive-widget=resizes-content`, the stream is `flex: 1; min-height: 0`, and no other element pads the bottom. Needs a check on the phone. |
| 2026-12-11 | the user (bug, second pass) | The focus-within padding did not remove the full-screen gap. Cause, likely: under the Fullscreen API Chrome shrank the layout viewport (`interactive-widget=resizes-content`) by more than the keyboard covers. Fix: the viewport now uses `interactive-widget=overlays-content`; `app/composables/useAppHeight.ts` sets `--app-h` from `window.visualViewport.height` and `--app-top` from its `offsetTop` on resize and scroll, and undoes any layout scroll; `.shell` is fixed at the top with `height: var(--app-h, 100dvh)` and `translateY(var(--app-top))`, so it falls back to `100dvh` without visualViewport. The focus-within padding rule stays. Needs a check on the phone. |
| 2026-12-11 | the user | The pop-over's Mode and Model rows are one line each: label left, select right at its content width (`width: auto; max-width: 60%`), `appearance: none` with a chevron drawn from two gradients in `--ink-secondary` and 36 px of right padding; still 44 px tall. |
| 2026-12-11 | the user | A prompt the server refuses (attachment refused, message too long, session ended, project changed meanwhile) comes back with `{t:'error', message, refused:'prompt'}`; the phone puts the text and chips back into the prompt unless the user has typed something new since. |
| 2026-12-11 | review | Fixed: the `@` list drops paths that are no longer regular files (lstat: deleted files still in the index, submodule folders, links); a root file such as `..env` is no longer refused as outside; the WebSocket handles each peer's messages one at a time in order, and a prompt re-checks after reading its files that the session is still the current one; Ctrl/Cmd+Enter does not send while Claude works; init and status `permissionMode` are clipped to 40 characters. |
| 2026-12-11 | review | Allow all never answers `ExitPlanMode`: approving a plan is not a tool permission, so plan mode would be pointless. It always shows a card, "Claude has a plan and wants to start", with the plan text, then Allow or Deny. Tested in `test/steer.test.ts`. |
| 2026-12-11 | the user (scope addition) | Pinch to zoom the chat text only. `html, .shell` get `touch-action: pan-x pan-y` and the viewport `maximum-scale=1`, so the page never zooms. `.stream` has `touch-action: pan-y`, `font-size: calc(1rem * var(--chat-scale))`, and every text size inside the stream is in `em` (steps, cards, chips), so only the chat scales; header, prompt bar and pop-over keep `rem`. `ChatStream.vue` tracks two touch pointers and scales by their distance ratio, keeps the entry under the pinch centre in place, and saves on release. `app/utils/chatScale.ts` (pure: clamp 0.8 to 2.0, 0.1 steps, localStorage `omnod.chatScale`) and `app/composables/useChatScale.ts`. Settings has "Chat text size" with A−, A+ and Reset (44 px, named) and the size as a percentage. No transitions on the scale. Android's font-size setting still scales everything through `rem`. The pinch itself needs a manual check on the phone. |
| 2026-12-11 | dev | Checked live against Claude Code 2.1.345 without a prompt (no tokens): `--permission-mode auto` is accepted and initialize reports `current_permission_mode: auto`; `set_permission_mode` answers `{mode}` and then a `system status` line carrying `permissionMode`; an invalid mode answers `subtype: error` with `error`; `set_model` answers `{model: <resolved id>}`, an unknown model an error; `interrupt` answers `{still_queued: []}`. The session reads the mode from the init response, from each turn's `system init` and from `system status` lines, so a mode the CLI reports is always what shows (one Omnod does not offer appears as a disabled entry). |
| 2026-12-11 | dev | The model select shows the picked value, or "as started (<model id>)" until one is picked, since the CLI starts with no `--model` and INV-6 keeps only `value`, `displayName`, `description` per model. `info` also carries `activeModel` (the model id the CLI reports). Mode and model selects keep showing the confirmed value until the CLI answers, with a "switching to …" hint; a refusal arrives as a `note` and shows as the plain notice. |
| 2026-12-11 | dev | Stop with a card pending: the CLI's `control_cancel_request` drops the card, and a stopped turn that leaves no turn running drops any card left behind. Turning allow all on does not answer cards already showing; they still need a tap. Attachments: at most 10 per prompt; the server reads each one when the prompt arrives (`readAttachments`) and refuses the whole prompt on the first bad file. Each attachment is one `{type:'text', text:'<file path="…">…</file>'}` block after the prompt's text block. |
| 2026-12-11 | dev | The agent icon is now a button (`aria-haspopup="dialog"`, `aria-expanded`) whose name is "Claude: working", "Claude: waiting for you" or "Claude: idle"; the sprite inside is decorative. The ☰ menu and the pop-over share one `layer` in `app.vue`, so opening one replaces the other's history entry and Android back closes whichever is open. |
- 2026-12-11 (orchestrator, with the user testing on the phone): keyboard handling.
  - Tried `overlays-content` with visualViewport sizing. The keyboard then covered the prompt in every view, so it was reverted.
  - Final, in `app/composables/useAppHeight.ts`:
    - normal view: `resizes-content`, and `.shell` takes `--app-h` from `visualViewport.height`;
    - full screen only: the VirtualKeyboard API (`overlaysContent = true`), with `.shell` lifted by `--kb-h` from `boundingRect`.
  - Why: in full screen, Chrome-family browsers shrink the page by the keyboard plus the hidden navigation bar, which left a gap in the app's colour.
  - The user confirmed on the phone that the gap is gone.
- 2026-12-11 (orchestrator): test reliability.
  - The `test/server.test.ts` `waitFor` matched messages from earlier turns, so the Stop step pressed Stop before the long turn began, making it flaky. Each wait now only looks past the previous match.
  - Test files run one at a time (`fileParallelism: false`); the phone has few spare cores.
  - The slash test tolerates a JSON read that lands mid-write.

## Plan Change Log

## Review Triage Log

### Pass 1 (quick lens), 2026-12-11. Verdicts: high 0, medium 4, low 3, false 0, maybe-false 2. Patched 7, rejected 2.

| Finding | Verdict | Route | Evidence / action |
|---|---|---|---|
| The `@` list includes deleted files and submodule entries | medium | patch | `ls-files --cached` lists tracked files that are deleted. Fix: keep only paths that exist as regular files. |
| A root file named `..env` is refused | low | patch | The `startsWith('..')` test is too broad. Fix: a separator-aware test. |
| Async prompts can be reordered, or lost on a project switch | medium | patch | An await without serialising; `s` was captured before it. Fix: chain per peer and re-check the current session. |
| Ctrl+Enter sends while busy | low | patch | `onKey` doesn't check `busy`. Fix: guard `submit()`. |
| Allow all auto-approves ExitPlanMode | medium | patch | Defeats plan mode (E01-REQ-12). The frozen INV-2 text says only permission requests are auto-allowed. Fix: always a card. |
| Pop-over focus lands on the title | low | reject | Focus still moves into the dialog, which meets the accessibility floor. Harmless. |
| The pinch may not register with `pan-y` | maybe-false | ask the user | Depends on Chrome's pointercancel timing. Settled by the user's check on the phone. |
| No automated check for the E01-REQ-16 header name or the 44 px rule | maybe-false | reject | The story's Verification marks these as manual on the phone, and no component-test setup exists. |
| Mode strings unclipped | low | patch | Trivial clip. |
| User: selects too wide, chevron cramped | medium | patch | User on the phone. |
| User: full-screen keyboard gap persists | medium | patch | The focus-within fix didn't help. Fix: `overlays-content` plus visualViewport sizing. |
| User: put the text back after a refused prompt | medium | patch | User request. Fix: `refused:'prompt'` tag and client restore. |

## Design Notes

- Attachment content block (golden): `{type:'text', text:'<file path="src/app.vue">\n…\n</file>'}` after the prompt's text block. The user message in the stream shows `📎 app.vue` chips, not the content.
- Mode labels: auto → "auto", default → "ask", acceptEdits → "accept edits", plan → "plan".
- The model list comes from the agent's own `models` (its `displayName`). Nothing is hard-coded.


## Verification

**Commands:**
- `npm test` -- expected: all pass, including the new matrix tests
- `npm run build` -- expected: succeeds on the phone; no `.node` files in `.output`

**Manual checks (if no CLI):**
- On the phone (production build), go through the story's Verify line: attach a file and ask about it; switch mode and model; stop a long turn; run a slash command; watch working and waiting; dictate with the keyboard.
