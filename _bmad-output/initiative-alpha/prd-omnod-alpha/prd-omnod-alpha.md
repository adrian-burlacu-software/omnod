---
title: "Omnod alpha"
template: prd
label: "Initiative PRD"
version: 1.5.0
status: final
created: "2026-12-11"
updated: "2026-12-11"
sources:
  - ../../../README.md
  - "Design discussion with the user, 2026-12-10 to 2026-12-11 (agent protocols, login policy, platform)"
---

# Omnod alpha

## Table of Contents

- [Problem and users](#problem-and-users)
- [OKRs](#okrs)
- [Scope and non-goals](#scope-and-non-goals)
- [Invariants](#invariants)
- [Shared nouns and seams](#shared-nouns-and-seams)
- [Journeys](#journeys)
- [Capabilities Matrix](#capabilities-matrix)
- [Epic map](#epic-map)
- [Deferred decisions and risks](#deferred-decisions-and-risks)

## Problem and users

For whoever builds or reviews Omnod's alpha: people, architects and coding agents. It builds on the [README](../../../README.md) and the design discussion recorded in its commit history.

**The problem.** Coding agents now write most of the code. The person's job is to ask, watch, answer the agent's questions and permission requests, and review what changed. Those tasks fit a phone, but today's tools do not: a terminal agent on a phone means a cramped screen, a phone keyboard for long prompts, and no comfortable way to read a diff. The person who has this worst runs agents from a phone, away from a desk.

**What this is.** Omnod is a touch-first web app that runs on Linux next to the user's own coding agents and opens in the phone's browser. It talks to the agents through their structured modes, shows their work, turns permission requests into taps, and puts every change up for review: nod it through or reject it.

**Who it serves.** First, the developer who builds it: running agents on Omnihome (Arch Linux ARM in proot on an Android phone, with little RAM to spare). Then anyone who runs a terminal coding agent on Linux and wants to steer it from a phone. No team or company users in the alpha.

## OKRs

The judge is the user, after a week of using the alpha on the phone. No numbers and no usage log: the user's own judgment of comfort is the measure. Whatever is not comfortable gets reported and fixed as it comes up.

**Objective O1: I can work comfortably with my coding agents from the phone.**

| ID | Measure | Passable | Good | Excellent | How measured, when read | Epics |
|---|---|---|---|---|---|---|
| **OKR-1 — Comfortable to work in** | The user's judgment after a week of use | I finished real tasks through Omnod without needing the terminal | I reached for Omnod by choice during the week | I stopped opening a terminal for agent work on the phone | The user's verdict at the end of the week | E01, E02, E03 |

Counter-checks moved to the invariants: no rejected change stays in the project, and no permission request is answered without the user's tap unless the user chose "allow all".

## Scope and non-goals

**In the alpha:**
- Run the user's own Claude Code through its structured mode, watch its work live, and answer its questions and permission requests by tap (E01).
- See every change as a live diff and accept or reject it (E02).
- Browse and read the project's code, with small edits by hand (E03).

**Later, and what brings it in:**
- Other agents through ACP and Codex (E04): when the Claude Code loop is comfortable.
- Install anywhere with `npx omnod`, npm and the AUR (E05): when someone other than the user wants to try it. Until then it runs from the repository.
- Several agents at once, in clones or worktrees, with the little working/waiting icons (E07): in the beta, once one agent is comfortable.
- A home-screen widget in the Omarchy shell for status and approvals (E06): when the browser loop is comfortable.
- Language servers (errors, go to definition): if reading code without them proves painful.
- IDE features such as extensions, a debugger or build tasks: maybe, once the alpha loop is comfortable. Omnod borrows VS Code's layout, not its scope, for now.

**Never:**
- A hosted service, accounts or a cloud backend.
- An agent of its own, API keys, or handling anyone's login: Omnod only drives agents the user installed and signed in to.
- A native Android app: the interface is a web page in the phone's browser.
- Notifications: Omnod shows that an agent waits for the user in its own view, never by pushing a notification.

**Feature parity.** Omnod offers what the agent's own app offers wherever the agent's protocol allows it: modes such as auto mode, prompts with files and code selections attached, and dictation. It does not invent agent features of its own.
- In the alpha: switching modes, with auto mode as the default; attaching files from the project; dictation; stopping the agent; resuming a conversation; choosing the model; slash commands.
- Later: asking about a code selection; attaching files from outside the project, such as images.

**Size check.** The alpha is three epics, and the user wants all three in it: code browsing with small hand edits is part of being comfortable, not an extra to cut.

## Invariants

From the user:
- **INV-1 — Tap to approve:** IF an agent asks permission, THEN Omnod shall wait for the user's answer.
- **INV-2 — Allow all is a choice:** Omnod shall answer permission requests by itself only when the user turned on "allow all" for that session.
- **INV-3 — Reject means gone:** IF the user rejects a change, THEN Omnod shall restore the affected files to their state before that change.
- **INV-4 — No overwrites:** IF the user and an agent change the same file, THEN Omnod shall keep both changes without silently discarding either.
- **INV-5 — Discover, never install:** Omnod shall never install an agent; it uses only the agents it finds on the machine.

Proposed by the product manager and kept by the user:
- **INV-6 — Own login:** Omnod shall never read, store or send the credentials of an agent.
- **INV-7 — Nothing hidden:** Omnod shall show every file change in the project in review, whichever agent or tool made it.
- **INV-8 — Local by default:** Omnod shall accept connections only from the same machine unless the user turns on network access.
- **INV-9 — Any Linux:** Omnod shall run on Linux with Node.js on `x86_64` and `aarch64`, with no native modules and no dependency on one distribution.

Auto mode, the default, is the agent's own mode: the agent decides most permissions itself, and any request it still sends follows INV-1. INV-2's "allow all" is Omnod's switch, separate from the agent's modes.

More rules will be found while building; each new one is added here.

## Shared nouns and seams

| Noun | What it is | Major states | Record held by |
|---|---|---|---|
| **Project** | A folder the user works in, normally a git repository | open, closed | The file system |
| **Agent** | A coding agent CLI the user installed, such as Claude Code | available, not installed, not signed in | The user's system |
| **Adapter** | Omnod's code that speaks one agent protocol: Claude Code stream-json, Codex JSON-RPC or ACP | — | Omnod |
| **Session** | One conversation with an agent in a project | starting, working, waiting for the user, idle, ended | The agent's own session store; Omnod keeps its id to resume |
| **Mode** | How much the agent may do without asking, as the agent defines it: for Claude Code, ask, accept edits, plan, auto and similar | one active per session | The agent; Omnod shows and switches it |
| **Prompt** | What the user asks, typed or dictated, with its attachments | draft, sent | Omnod until sent, then the agent's session |
| **Attachment** | Context added to a prompt: a file, a selection of code, or an image | — | Omnod, sent with the prompt |
| **Event** | One thing the agent reports: reply text, a tool step, a question | — | Omnod, in memory for the session |
| **Permission request** | The agent asking to run a tool or change a file | pending, allowed, denied | The agent protocol; Omnod relays it |
| **Change** | A difference in one file since the last review | to review, accepted, rejected | The git working tree |

```mermaid
flowchart LR
  Phone["Phone browser<br/>(Omnod UI)"] <-->|"HTTP and WebSocket"| Server["Omnod server<br/>(Node.js, Nuxt)"]
  Server <-->|"JSON over stdin/stdout"| Agent["User's agent CLI<br/>(Claude Code, Codex, ACP agents)"]
  Server <-->|"diff, restore"| Git["git working tree"]
  Agent -->|"edits files"| Git
```

**Seams:**
- **Agent CLIs:** prompts, events and permission answers cross as JSON over standard input and output. The other side is owned by each agent's maker (Anthropic, OpenAI and others), so its protocol can change without notice.
- **git:** Omnod reads diffs and restores files. The user's repository is the user's.
- **Phone browser:** Android's browser draws the interface, and its keyboard and dictation provide text and voice input.

## Journeys

**UJ-1 — Ask, watch, nod.** The user, on the phone, wants an agent to make a change.
1. Opens Omnod from the launcher and picks a project (E03 for browsing, E01 for the rest).
2. Asks for the change by voice or text (E01).
3. Watches the agent's replies and steps arrive live (E01).
4. Answers questions and permission requests with taps (E01).
5. Sees the diff of every change at all times, updating live as the agent works, and can tap into a file to watch it being modified (E02).
6. When the agent's icon stops, it is safe to edit: the user accepts or rejects each change, or fixes something by hand (E02, E03).

```mermaid
flowchart LR
  A["Pick project"] --> B["Ask by voice or text"] --> C["Watch live"]
  C --> D{"Agent asks?"}
  D -->|"yes"| E["Tap allow or deny"] --> C
  C -.->|"live diff all along"| F["Diffs update as files change"]
  D -->|"done, icon stops"| G["Accept, reject or edit"]
```

**UJ-2 — Read and fix.** The user opens a file, reads it, fixes a line by hand, and the edit shows up in review like any other change (E03, E02).

**UJ-3 — Another agent.** The user picks Codex or an ACP agent instead of Claude Code, and UJ-1 works the same way (E04, later).

**UJ-4 — Several agents at once.** The user runs several agents at the same time, each in its own clone or git worktree of the same repository, so they do not get in each other's way. The user sees all of them in one list, is told when one goes idle or waits for an answer, and jumps to it to respond. Later, in the beta (E07).

## Capabilities Matrix

| ID | Capability | Owning Epics | OKRs Moved |
|---|---|---|---|
| **CAP-1 — Agent link** | Run the user's agents through their structured protocols: sessions, events, permission answers | E01, E04 | OKR-1 |
| **CAP-2 — Phone cockpit** | Prompt by voice or text with project files attached, live activity, taps for questions and permissions, modes, model, stop, resume, slash commands | E01 | OKR-1 |
| **CAP-3 — Change review** | A live diff of every change, accept or reject | E02 | OKR-1 |
| **CAP-4 — Code reading** | Browse, read and lightly edit the project | E03 | OKR-1 |
| **CAP-5 — Distribution** | npm, `npx omnod`, AUR, launcher entry | E05 | — |
| **CAP-6 — Home-screen presence** | Status and approvals in the Omarchy shell | E06 | — |
| **CAP-7 — Many agents** | Several agents at once in clones or worktrees, with working and waiting icons | E07 | OKR-1 |

**The user's picture: panes, as in VS Code.** Each capability shows as a pane:

| Pane | Capability |
|---|---|
| Code files, in tabs | CAP-4 |
| Project structure | CAP-4 |
| Git changes, maybe grouped | CAP-3 |
| Agents quickview | CAP-2 in the alpha (one agent), CAP-7 later |
| Chat | CAP-2 |

How the panes fit a phone screen is open (OQ-4).

## Epic map

### E01: Ask and watch
Owns CAP-1 (Claude Code adapter) and CAP-2, as the chat and agents quickview panes. The server runs the user's Claude Code in its structured mode, and the phone shows its work live and turns its questions and permission requests into taps. Done when the user asks for a change from the phone and sees it through without touching a terminal. Moves OKR-1. Needs nothing from other epics.
Saved for this epic:
- Command as omalauncher uses it: `claude -p --input-format stream-json --output-format stream-json --verbose --include-partial-messages --permission-prompt-tool stdio`.
- Plain `child_process`, no `node-pty`.
- Nuxt with Vue for the interface.
- Sessions survive an Omnod restart and can be resumed.
- Voice comes from Android's own dictation in the browser.
- Alpha agent features: modes with auto as the default, attach project files, dictation, stop, resume, model chooser, slash commands.
- Maybe a raw output view; the user thinks making it a hard rule is pushing it.

### E02: Nod
Owns CAP-3. Every change since the last review shows as a live diff, and the user accepts or rejects it. Done when a rejected change is gone from the files and an accepted one stays. Moves OKR-1. Needs a running session from E01 to produce changes, but also works on changes made by hand.
Saved for this epic:
- Diffs from `git diff`; the merge view from `@codemirror/merge`.
- The diff is always visible and updates live while the agent works; tapping a file shows it being modified.

### E03: Read the code
Owns CAP-4. Browse the project, read files comfortably on a narrow screen, and fix small things by hand. Done when the user can find and read any file from the phone. Moves OKR-1. Its edits go through E02's review.
Saved for this epic:
- Later: select code and ask about it.
- Files open in tabs.
- CodeMirror 6; one file at full width; files and search as swipe-in sheets, an idea from the README until OQ-4 settles the panes.
- The agent's icon stopping is the cue that editing is safe.
- Maybe: block hand edits to a file for a few seconds after the agent last changed it.

### E04: Any agent (later)
Owns CAP-1 for other agents: one ACP adapter (Copilot CLI, opencode, Cursor, Qwen, Kimi and others) and one for Codex JSON-RPC. Done when UJ-1 works with at least one non-Claude agent. Needs E01's adapter shape.

### E05: Install anywhere (later)
Owns CAP-5. `npx omnod`, an npm package, an AUR package and a launcher entry. Done when Omnod installs on a fresh Linux machine with one command.

### E06: Home-screen widget (later)
Owns CAP-6. A Quickshell widget for Omarchy and Omnihome showing agent status and permission requests, opening the full view on tap.

### E07: Several agents at once (later, beta)
Carries UJ-4. Several agents run at the same time, each in its own clone or git worktree of one repository, listed together so the user sees at a glance which one needs them. Done when the user can keep two agents busy from the phone and always knows which one is waiting.
Saved for this epic:
- Each agent shows as a little animated icon: it moves while the agent works, and stops and glows yellow when the agent is idle or waiting for the user.
- No notifications: the user said they "would be horrible".

**Take up E01 first:** it carries the biggest unknown, whether Claude Code's structured mode works under proot on the phone, and nothing else is useful without it. E01 is also the epic the user is least sure of, because it does a lot; the user chose to keep it whole.

## Deferred decisions and risks

| ID | Decision or question | Settled by | Needed by |
|---|---|---|---|
| **OQ-1 — Reject without git** | How rejecting works in a folder that is not a git repository: refuse, or keep Omnod's own copies | E02 | Start of E02 |
| **OQ-2 — Review grain** | Accept or reject per file, or per change inside a file | E02 | Start of E02 |
| **OQ-3 — Remote access** | How to use Omnod from another device safely (token, tunnel) | the user | Before anyone uses it off the phone |
| **OQ-4 — Panes on a phone** | How the five panes fit a narrow screen: full-screen views to swipe between, sheets, or splits | UX design, before E01's interface | Start of E01 |

**Decided while writing this PRD:**
- **Resume after restart:** sessions survive an Omnod restart and can be resumed.
- **UI framework:** Nuxt with Vue.
- **E01 stays whole:** Ask and watch is not split.

**Risks:**
- **Agent protocols change without notice.** Keep each adapter small and note which agent versions were tested.
- **proot surprises on the phone.** Prove Claude Code's structured mode on the phone at the start of E01, before building UI.
- **Little RAM on the phone.** Keep the server small, with no bundled language servers or headless browsers. Run Nuxt's built production server on the phone, not its development server.
- **Where agent makers draw the line on third-party front ends.** Stay with the user's own installed, signed-in CLI, never a login or API key of Omnod's, as omalauncher does.
