---
title: 'Ask Claude Code from the phone and tap to approve'
type: feature
ticket: '1'
created: '2026-12-11'
status: built
baseline_revision: '5f182fe62be6295832cd07cc858d55232e40827d'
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
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/wireframes/panes.html
  - _bmad-output/initiative-alpha/tickets/epic-ask-and-watch/tickets/spike-structured-mode-under-proot.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E01-REQ-01, E01-REQ-02, E01-REQ-03, E01-REQ-04, E01-REQ-05, E01-REQ-06, E01-REQ-07, INV-1, INV-5, INV-6, INV-8, INV-9, OKR-1

**Problem:** There is no app yet: the user can only drive Claude Code from a terminal on the phone.

**Approach:** Build the Nuxt app's base: a loopback-only Nitro server that runs `claude` in stream-json mode over plain pipes, plus one WebSocket to the phone. On top of it, build the Chat surface (header, stream, prompt bar, permission, question and error cards, project picker), themed live from Omarchy.

## Boundaries & Constraints

**Always:**
- INV-1: a permission request waits for the user's tap.
- INV-5: discover `claude` on PATH, never install it.
- INV-6: never read, store, log or send credentials. The env is inherited unchanged and `ANTHROPIC_API_KEY` is never set. From `claude auth status --json`, keep only `loggedIn` and drop everything else unread.
- INV-8: listen on 127.0.0.1 only, and refuse any non-loopback remote address on HTTP and on the WebSocket.
- INV-9: no native modules at runtime (the `.output` is pure JS), and no distro-specific calls.
- WCAG 2.2 AA with runtime contrast lift. Android fonts only.

**Never:**
- Modes, model, stop, allow all, mic or dictation, attachments, slash commands, agent quick view (1.2).
- Resume and session lists (1.3).
- Diffs, change cards, Changes and Files sheets (Nod, Read the code).
- node-pty; editing Claude Code's settings or sessions; notifications, vibration or sounds.

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E01-REQ-01 | Found and signed in | `claude` on PATH, `loggedIn: true` | The picker shows "Claude Code ready" | — |
| E01-REQ-01 | Not signed in | `loggedIn: false`, or a turn's result says it is not logged in | "Sign in with Claude Code itself" and nothing else | Prompt disabled |
| E01-REQ-01 | Not found | No `claude` on PATH | "Claude Code was not found", with no install offer | Prompt disabled |
| E01-REQ-02 | Pick project | The user taps a folder | The session spawns with `cwd` set to it; the header shows its name | A folder that doesn't exist is refused with a plain message |
| E01-REQ-03/04 | Ask | Prompt "list the files here" | The `user` message is sent on stdin; `text_delta`s append live; each `tool_use` shows `▸ Bash ls` | Malformed lines are skipped |
| E01-REQ-05, INV-1 | Permission | `can_use_tool` for Write | A card shows "Claude wants to use Write: hello.txt"; nothing is sent until the tap; Allow returns `allow` + `updatedInput`, Deny returns `deny` | The card stays until answered, including across a phone reconnect |
| E01-REQ-06 | Question | `can_use_tool` with `tool_name: AskUserQuestion` | A question card shows each question's options plus a free text box; the answer goes back and the agent continues | — |
| E01-REQ-07 | Crash | The process exits mid-turn | Error card: "Session ended", the last stderr line or result error, and Start again | Start again respawns in the same folder |
| spike | Interrupted result | `error_during_execution` after an interrupt | A quiet `stopped` line, shown after any late deltas | Not an error card |
| INV-8 | Remote client | Request from a non-loopback address | Refused (403 / socket closed) | — |

</frozen-after-approval>

## Code Map

The repo is greenfield: only README.md and LICENSE exist. New files:

- `package.json`: `nuxt`, plus `vitest` as a dev dependency. Scripts: `build`, `start` (`node bin/omnod.mjs`), `test`. `"type": "module"`.
- `nuxt.config.ts`:
  - `nitro.experimental.websocket: true`
  - `devServer.host: '127.0.0.1'`
  - `app.head`: viewport, lang, a `<link id="theme" href="/theme.css">`
  - no fonts module
- `bin/omnod.mjs`: forces `HOST=127.0.0.1` / `NITRO_HOST=127.0.0.1`, sets `PORT` (default 4917, or `--port`), then imports `.output/server/index.mjs` and prints the URL.
- `server/utils/claude.ts`: `findClaude()` searches PATH with fs, honours `OMNOD_CLAUDE` (used by tests), and does not use a shell. `authStatus()` runs `claude auth status --json` and keeps `loggedIn` only.
- `server/utils/session.ts`: `ClaudeSession` (an EventEmitter).
  - Spawns with the spike's arguments: `-p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio`, with no model or settings overrides.
  - Uses readline and sends `initialize`.
  - Methods: `prompt()`, `answerPermission()`, `answerQuestion()`.
  - Normalises events via `normalize()`.
  - Keeps the transcript for replay.
  - Tracks the last stderr line.
- `server/utils/normalize.ts`: maps raw stream-json lines to UI events. Pure, unit-tested against `test/fixtures/spike-events.jsonl`, a trimmed copy of the spike log.
- `server/utils/sessions.ts`: one live session per project folder (the alpha has one agent), in-memory.
- `server/utils/loopback.ts`: `isLoopback(addr)` for `127.0.0.0/8`, `::1` and `::ffff:127.*`.
- `server/middleware/loopback.ts`: returns 403 for non-loopback requests.
- `server/routes/_ws.ts`: `defineWebSocketHandler`. Checks loopback on open. Sends `hello` (agent status, current project, transcript replay, pending cards), then relays events in both directions.
- `server/api/projects.get.ts`: lists the subfolders of the projects root, which is `OMNOD_PROJECTS` or `~/code` and falls back to `~`.
- `server/routes/theme.css.ts`: reads `~/.config/omarchy/current/theme/colors.toml` on each request, maps the roles to DESIGN tokens, lifts contrast, falls back to tokyo-night, and sends `Cache-Control: no-store`.
- `server/utils/theme.ts`: a minimal `key = "#hex"` parser, WCAG luminance and ratio, and a lightness lift that keeps the hue.
- `server/plugins/theme-watch.ts`: a best-effort `fs.watch` on the theme directory that pushes `{t:'theme'}`. No polling, for the battery.
- `app/app.vue`: the Chat surface.
- `app/composables/useOmnod.ts`: the WebSocket client with reconnect, and reactive state.
- `app/components/`: `AppHeader`, `AgentIcon`, `ChatStream`, `PromptBar`, `PermissionCard`, `QuestionCard`, `ErrorCard`, `ProjectPicker`, `ConnectionBar`, `AppMenu` (☰ with Chat and Projects only).
- `app/assets/omnod.css`: token CSS variables with fallbacks via `:where(:root)`, components per DESIGN.md, and `prefers-reduced-motion`.
- `test/fake-claude.mjs`: a scripted stand-in for `claude`, reached through `OMNOD_CLAUDE`, that replays the fixture and reads control responses. Used for session and crash tests.
- Spike sources to copy from (outside the repo): log `/tmp/claude-1000/-home-omarchy/e61788fd-8318-4435-83fd-08d3a062ec4e/scratchpad/spike/node-run/events.jsonl` (lines are `{dir,t,msg}`; the fixture keeps `msg` of `dir:'in'` lines) and script `.../scratchpad/spike/spike.mjs`.
- Reuse the spike's `spike.mjs` queue/answer shapes (see the spike Notes). Do not copy its `--setting-sources project`, `--model`, `--tools` or budget flags.

## Tasks & Acceptance

**Execution:**
- [x] `package.json`, `nuxt.config.ts`, `.gitignore`, `bin/omnod.mjs` -- scaffold Nuxt 4 with WebSocket and the loopback launcher -- base for every later epic
- [x] `server/utils/{claude,normalize,session,sessions,loopback,theme}.ts` -- agent discovery, stream-json bridge, contrast -- the core logic, kept pure where possible
- [x] `server/{middleware,routes,api,plugins}/*` -- loopback guard, WebSocket, projects, theme.css, theme watch
- [x] `app/**` -- Chat surface, cards, picker, header, menu, connection bar, live region -- per DESIGN/EXPERIENCE, option E
- [x] `test/*.test.ts`, `test/fake-claude.mjs`, `test/fixtures/spike-events.jsonl` -- unit tests for normalize, theme or contrast, loopback and the TOML parser; session tests for allow, deny, question and crash against the fake
- [x] README.md -- a short "run it" section (`npm run build && npm start`, loopback-only)

**Acceptance Criteria:**
- E01-REQ-04: WHILE text deltas arrive, the phone shall append them to the current reply without re-rendering earlier messages.
- E01-REQ-05: WHEN the phone reconnects while a permission request is pending, the phone shall show that card again.
- INV-6: The server shall pass `process.env` to `claude` unchanged and shall never write or log `auth status` fields other than `loggedIn`.
- DESIGN: WHEN `colors.toml` changes and the page regains focus or receives `theme`, the page shall recolour without a reload.
- Accessibility: Every control shall have an accessible name; a polite live region shall announce "waiting for you" and "reconnecting".

## Implementation Notes

| Date | Source | Note |
|---|---|---|
| 2026-12-11 | user (scope addition) | Installable PWA that opens full screen: hand-written `public/manifest.webmanifest` (`display: fullscreen`, `display_override: [fullscreen, standalone]`, portrait, tokyo-night colours), icons 192/512 plus a maskable 512 and an apple-touch icon drawn from the pixel creature by `scripts/make-icons.mjs` (Node built-ins only; the creature lives in `app/utils/sprite.js`, shared with `AgentIcon`). `theme-color`, `mobile-web-app-capable`, `viewport-fit=cover` in `app.head`; header, connection bar and prompt bar pad with `env(safe-area-inset-*)`. `public/sw.js` is a network-only passthrough (caches nothing), registered from `app.vue`. No PWA dependency. |
| 2026-12-11 | user (scope addition) | `bin/omnod.mjs` opens `http://localhost:<port>/` once the port accepts connections (polls 127.0.0.1 for up to 10 s): Omnihome's `omnihome-open-url.sh` if executable, else `xdg-open` on PATH, else only the printed URL. `spawn` with args, detached, output ignored, failures swallowed. `--no-open` / `OMNOD_NO_OPEN=1` skip it; never opens under `VITEST`, `NODE_ENV=test` or `CI`. |
| 2026-12-11 | dev | Questions: the `allow` + `updatedInput.answers` shape was checked live against Claude Code 2.1.345 (haiku, `--tools AskUserQuestion`): the tool_result read `Your questions have been answered: "Which colour do you prefer?"="Blue"` and the agent replied `Blue`. `QUESTION_ANSWER_MODE = 'allow'` in `server/utils/session.ts`; the `deny` fallback is kept behind that constant. Multi-select and free-text answers are joined with ", ". |
| 2026-12-11 | dev | INV-8 hardening beyond the remote-address check: HTTP requests also need a loopback `Host` header (blocks DNS rebinding), and the WebSocket upgrade refuses a non-loopback `Origin` (a web page in the phone's browser could otherwise drive the agent, since WebSockets skip CORS). |
| 2026-12-11 | dev | Contrast lift: text tokens are lifted to 4.5:1 against all three surfaces; `border-frame` to 3:1 (DESIGN's frame rule), which brightens tokyo-night's `muted` to `#66709f`; `ink-secondary` becomes `#878fb4`. The CSS fallbacks in `omnod.css` use the lifted values. An extra `--on-waiting` token carries the connection bar's text colour. Themes that lack a role get it derived from their own background and foreground. |
| 2026-12-11 | dev | Extra files beyond the code map: `server/utils/hub.ts` (connected peers and broadcast, shared by the WebSocket and the theme watcher), `server/utils/themeFile.ts`, `app/components/ChatItem.vue` (one component per stream entry, so a delta re-renders only its message: E01-REQ-04), `tsconfig.json`, `vitest.config.ts`. A new project replaces the previous session only when that one is idle. Answered cards leave a quiet `allowed: …`, `denied: …` or `answered: …` line. |
| 2026-12-11 | dev | `npm install` reports esbuild's postinstall as not approved by npm 11's `allowScripts`; the build works without it (the platform binary comes from its optional dependency). No `node-gyp`, and `.output` holds no `.node` files. |
- 2026-12-11, user after trying it on the phone (source: the user): (1) ☰ → Settings screen with "Keep screen on" (screen Wake Lock, saved in localStorage, retaken when the page returns; `app/composables/useKeepAwake.ts`, `app/components/SettingsScreen.vue`). (2) The `claude` label left of the prompt box is gone to save room; the agent's name stays in the placeholder ("ask claude…") and the agent icon's accessible name. (3) Send is an up-arrow icon button (accessible name "Send"). Brave would not install the PWA: Brave on Android makes home-screen shortcuts, not WebAPKs; Chrome is the install path.
- 2026-12-11 (source: the user): Settings has a "Home screen" row with an Add button. It uses the browser's own install offer (`beforeinstallprompt`, kept by `app/plugins/install.client.ts` + `app/composables/useInstall.ts`). Without an offer (Brave, already dismissed) it says to use the browser's ⋮ menu. Once installed it says so and hides the button.
- 2026-12-11 (decision, the user): neither Brave nor Chrome on the phone offers to install the app from `http://localhost:4917`, although the Settings install check shows everything green (secure page, service worker activated and in control, manifest loads). Headless Chromium also reports no installability errors. The user chose to live with a browser tab for now. The manifest now uses `display: standalone` with `display_override: [fullscreen, standalone]`, the service worker registers in a client plugin at startup, and Settings keeps the Add button and an Install check list. https or Omnihome shortcuts are for later (OQ-3 / the home-screen widget epic).
- 2026-12-11 (source: the user): Settings has a "Full screen" switch (Fullscreen API, `app/composables/useFullscreen.ts`), saved in localStorage. Browsers only allow it from a tap and drop it on reload or Android back, so while it is on, the next tap re-enters full screen. This gives the room the PWA install would have given.

## Plan Change Log

## Review Triage Log

### Pass 1 (quick lens), 2026-12-11. Verdicts: high 1, medium 4, low 2, false 0, maybe-false 0. All routed to patch.

| Finding | Verdict | Route | Evidence / action |
|---|---|---|---|
| A card tapped while disconnected stays disabled after reconnect | high | patch | `PermissionCard.tap` sets `sent` before `send()`, whose false return is ignored. `hello` keeps the same `:key`, so the instance stays locked and the agent waits forever (INV-1). Fix: key by a hello counter, and disable the buttons while disconnected. |
| After a recheck turns the agent ready, the shown project has no session | medium | patch | `openProject` skips the spawn when the agent is not-found or signed-out, and nothing spawns later. Fix: spawn on becoming ready, and drop the no-op delete. |
| Duplicate theme links; a stale one can win | medium | patch | Each tick inserts after the first `#theme` link and removes only that one. Fix: mark theme links and remove all the others on load. |
| Every `error_during_execution` shows as stopped | medium | patch | Story 1 sends no interrupt, so real failures were hidden. Fix: a server-only `interrupt()` flag; stopped only when it is set, otherwise an error note. |
| The crash card can show a stale `lastError` or `lastStderr` | medium | patch | Never cleared per turn. Fix: clear both in `prompt()`. |
| Switching away from a busy session hides its permission card | low | patch | `wire()` drops the events of a non-current session. Fix: refuse the switch while it is busy or waiting. |
| No Check again in Chat when signed out or not found | low | patch | It existed only in the picker. Fix: add an inline button. |

## Design Notes

- **Questions:** Claude Code asks through the `AskUserQuestion` tool, which arrives as a `can_use_tool` request. The answer is `allow` with `updatedInput: {...input, answers: {[question]: label-or-text}}`. Check this live against the real CLI once. If the agent ignores it, fall back to `deny` with message `"The user answered: …"`, which the spike showed reaches the agent as a tool_result, and record which one was used.
- **Sign-in:** besides the startup probe, if a turn's result or the assistant text matches the CLI's own not-logged-in wording (`/login`), switch to the signed-out state.
- **Stopped vs crashed:** a `result` with `error_during_execution` and no process exit means stopped. A process `exit` while a turn runs, or with a card pending, means the error card. An exit while idle means a quiet "session ended" with Start again.
- **Native prebuilt build tools:** esbuild, rollup and oxc ship platform binaries as build-time dev dependencies. Nothing is compiled (no node-gyp), and the shipped `.output` is plain JS. The INV-9 check is `npm ls` with no `node-gyp`/`install` scripts, plus `.output` holding no `.node` files.
- **One WebSocket message shape:** `{t, ...}` JSON both ways. The server is the source of truth, and the client only renders.

## Verification

**Commands:**
- `npm test` -- expected: all unit and fake-session tests pass
- `npm run build` -- expected: the build succeeds on the phone (aarch64), with no `.node` files in `.output`
- `node bin/omnod.mjs & ss -ltn | grep 4917` -- expected: bound to `127.0.0.1:4917` only
- `curl -s localhost:4917/theme.css` -- expected: CSS variables from the live theme; `--ink-secondary` is lifted above 4.5:1

**Manual checks (if no CLI):**
- On the phone (production build): pick a project and ask "list the files here". The reply streams and the tool step shows. Ask it to create a file: Allow writes the file, Deny writes nothing. Kill the `claude` pid mid-turn and the error card appears. With PATH lacking `claude`, the "not found" message shows. The desktop stays responsive throughout.
