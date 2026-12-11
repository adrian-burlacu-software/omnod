# Omnod

**Review and steer your coding agent from your phone, with a thumb.**

Omnod is a touch-first cockpit for AI-written code, written in TypeScript
for **any Linux**. You tell the agent what you want, watch it work, read what it changed,
and nod the good changes through. When fixing a line yourself is quicker than
asking, you can do that too.

> **Status: idea stage.** There is no code yet. This repository holds the plan.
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
|  - diff review           | HTTP, |  - runs your own coding agent in a |
|  - prompt, voice, sheets |   WS  |    terminal it shows on the phone  |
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
  Gemini CLI, opencode, Copilot CLI...), signed in with your own account, in a
  terminal it shows in the browser, and adds a touch layer on top: a prompt
  box with voice, big buttons for the agent's questions and permission
  prompts, and diff review from `git diff`.
- **Small adapters per agent.** Recognizing an agent's questions and
  permission prompts is the only agent-specific part. Claude Code comes
  first; any agent without an adapter still works as a plain terminal with
  the prompt box and diff review.
- **A small local server** (Node.js and TypeScript) that serves the UI and the
  project files, and runs that terminal.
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
