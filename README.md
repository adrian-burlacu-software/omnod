# Omnod

**Review and steer your coding agent from your phone, with a thumb.**

Omnod is a touch-first cockpit for AI-written code, written in TypeScript
for **any Linux**. You tell the agent what you want, watch it work, read what it changed,
and nod the good changes through. When fixing a line yourself is quicker than
asking, you can do that too.

> **Status: early alpha.** Ask Claude Code from the phone and tap to approve
> works; diffs, review and the other agents are still to come.
> Ideas and feedback are welcome in [issues](../../issues).

## Why

Most code is now written by coding agents like Claude Code, Codex or Gemini CLI.
What's left for the person is reading, reviewing and steering, and those work
fine on a phone. Typing hundreds of lines on a phone keyboard doesn't.

Desktop editors such as VS Code assume a mouse, a wide screen and a lot of
typing. Squeezed onto a 6-inch screen, they feel like using a laptop through a
keyhole. Omnod starts from the other end: one screen, one thumb, and an agent
that does the typing.

## What it will do

- **Ask:** describe a change by voice or text, with the current file or a
  selection as context.
- **Watch:** follow the agent as it works: what it reads, what it runs, and what
  it asks permission for, with approve and deny one tap away.
- **Review:** read every change as a diff and accept or reject it per change.
  The nod is the core gesture.
- **Read:** browse and read code comfortably on a narrow screen, with
  highlighting, search and folding.
- **Fix:** make small edits yourself when that's faster than asking.

The interface is designed for touch from the start: one file at full width,
files, search and git as swipe-in sheets, large tap targets, long-press actions
and pinch to zoom.

## How it will work

```
Phone browser                      Linux (this phone, or a machine you reach)
+--------------------------+       +------------------------------------+
| Omnod UI                 |       | Omnod server                       |
|  - CodeMirror 6 viewer   |  <--> |  - project files                   |
|  - diff review           | HTTP, |  - runs your own coding agent and  |
|  - prompt, voice, sheets |   WS  |    talks to it in structured JSON  |
+--------------------------+       |  - optional language servers (LSP) |
                                   +------------------------------------+
```

- **Pure Node.js, on any Linux.** The server is TypeScript on Node.js and
  depends on no particular distribution, on `x86_64` and `aarch64`: the Linux
  guest on an [Omnihome](https://github.com/adrian-burlacu-software/omnihome)
  phone, an [Omarchy](https://omarchy.org) laptop, a Debian server or a
  Raspberry Pi. macOS should work too.
- **Its interface opens in a browser**, so on a phone Android's own keyboard,
  dictation, autocorrect and selection handles just work. The launcher entry
  opens it like an app.
- **[CodeMirror 6](https://codemirror.net/)** for reading and editing, and its
  merge view for reviewing diffs. It's light and built with mobile in mind.
- **Any coding agent, made touch-friendly.** Omnod doesn't embed an agent or
  handle any login. It starts the agent you already use (Claude Code, Codex,
  opencode, Copilot CLI...), signed in with your own account, and talks to it
  through the machine-readable mode the agent itself provides. Nothing reads
  the terminal screen: replies stream in as they're written, tool steps show
  as they happen, and permission requests arrive as real requests that a tap
  answers.
- **Three small adapters cover most agents:**
  - **Claude Code** through its stream-json mode (`claude -p --input-format
    stream-json --output-format stream-json --permission-prompt-tool stdio`);
  - **Codex** through its JSON-RPC protocol;
  - **ACP**, the [Agent Client Protocol](https://agentclientprotocol.com),
    for the many agents that speak it (Copilot CLI, opencode, Cursor, Qwen,
    Kimi and others).
- **Diff review from `git diff`**, so it works the same whichever agent made
  the change.
- **A small local server** (Node.js and TypeScript) that serves the UI and the
  project files and runs the agents as plain child processes, with no native
  modules. A raw-output view stays available for when you want to see
  everything.
- **Language servers are optional.** Errors and go-to-definition are nice to
  have, but the agent does the heavy lifting.

## Where it comes from

Omnod grew out of [Omnihome](https://github.com/adrian-burlacu-software/omnihome),
which runs a full [Omarchy](https://omarchy.org) (Arch Linux) desktop as an
Android phone's home screen. With coding agents running on the phone itself,
reviewing and steering the agent from the phone turned out to be the real use
case. Omnod is the tool shaped for that.

It runs on any Linux and is meant to feel especially at home on Omnihome and
Omarchy, following the Omarchy theme colors. Since the interface is a web page,
you can also use it from any phone browser that can reach an Omnod server, for
example one running on your laptop.

**Why "Omnod":** you *nod* the agent's work through, and the *Om-* places it in
the family alongside Omarchy, Omnihome and friends.

## First version

The smallest version worth using:

1. Open a project folder.
2. Ask the agent for a change.
3. Watch it work and answer its permission requests.
4. Review the diff: accept or reject.
5. Done.

Everything else (language servers, git sheets, themes, multiple agents) comes
after that loop feels good with one thumb.

## Run it

Needs Node.js and [Claude Code](https://claude.com/claude-code) on `PATH`,
signed in with your own account (Omnod never installs it or touches your login).

```sh
npm install
npm run build && npm start      # or: node bin/omnod.mjs --port 4917
```

The server listens on `127.0.0.1` only and refuses anything that is not this
machine. Once it is listening it opens `http://localhost:4917/` for you: on
Omnihome through Android's browser (or the installed app), elsewhere with
`xdg-open`. Pass `--no-open` (or set `OMNOD_NO_OPEN=1`) to only print the URL.
In Chrome, "Install app" adds Omnod to the home screen; it then opens full
screen. Projects are the folders in `OMNOD_PROJECTS`, else `~/code`, else `~`.

`npm test` runs the unit tests and, after a build, an end-to-end test against
a scripted stand-in for `claude`.

## Install (planned)

Omnod will be published on npm as `omnod`, with prebuilt binaries for its
one native part (the terminal), so it installs on any Linux with Node.js:

```sh
npm install -g omnod    # or try it without installing: npx omnod
```

Arch and Omarchy users will also get an [AUR](https://aur.archlinux.org/)
package:

```sh
yay -S omnod
```

It will need at least one coding agent installed and signed in with your own
account, such as [Claude Code](https://claude.com/claude-code), Codex or Gemini
CLI. Omnod never sees your login: the agent's usage counts against your own
plan exactly as it would in a normal terminal.

## License

[MIT](LICENSE)
