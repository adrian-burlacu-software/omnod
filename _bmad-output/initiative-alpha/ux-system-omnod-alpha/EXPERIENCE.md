---
title: "Omnod alpha: experience"
status: final
updated: "2026-12-12"
---

# Omnod alpha: experience

How Omnod is laid out and behaves on a phone, for every alpha epic. On any conflict with a mockup, this file wins.

## Information architecture

Settles OQ-4 (panes on a phone). Portrait phone first; one surface at a time, never side-by-side splits.

| Surface | Pane (PRD) | How you get there | What it holds |
|---|---|---|---|
| **Chat** (home) | Chat | Start; ‹ back; ☰ Chat; tapping outside a sheet closes it | The conversation, tool steps, permission and question cards, and one **change card** per changed file |
| **Changes sheet** (right) | Git changes | ☰ Changes; the header's change count | The live list of changed files (working copy against git's staged copy, whoever changed them), each with its counts, in project-tree order; a hand edit that could not be staged on its own carries a **yours** tag until it is nodded or changes again (story 3.3). Tapping a file opens its diff |
| **Diff** (full width, over chat) | Git changes | Tap a file in the Changes sheet or a change card; ‹ back returns to the list | A change card opens its moment's diff instead: read-only, the word `then` in the header, no bar and no nod bar (the user wanted the room, 2026-12-11), and a `now ›` button while the file has a live change. Otherwise one file's live diff, staged copy against working file, with the **nod bar** on top: ✓ file and ✗ file, then ↓ next change `n/m` with ✓ and ✗ for the change in view, which is outlined. Accept stages in git; Reject puts the staged copy back in the working file. The only place to accept or reject (story 2.2). Wrap and line numbers follow Settings, as in the file view (numbers count the working file's lines; removed lines have none), and unchanged lines are shaded in alternation, under the added and removed colours. **Double-tapping a line** (live or `then`) opens the file view at that line, read-only (never in edit mode), centred and marked like a search hit; ‹ back returns to the diff. A removed line opens at the line its removal sits before; a deleted file's diff opens nothing. A single tap or a scroll does nothing (the user, 2026-12-12). |
| **Files sheet** (left) | Project structure | ☰ Files | A **name box** at the top, with its own **`.*` Pattern** and **`Aa` Match case** toggles in one small row under it (off at first, remembered on the phone apart from Search's). Files filter as the user types, by their own name only, never their folders, among the project's files git does not ignore (so not `node_modules`, which the tree still shows; "Only the first 5,000 files are searched" when the list was cut): Pattern off, the name holds the text; Pattern on, a regular expression ("Not a valid pattern" when it is not one); any case unless Match case is on. While it has text the matching files (name with the match marked, folder dimmed; names starting with the text first, then shorter names) replace the tree, at most 50 ("Showing the first 50"), "No files match" when none do, and clearing it brings the tree back. The name stays while the sheet is closed. Below it, the project tree, everything but `.git` (dot-files and `node_modules` included). Folders first, then files, by name in the Changes list's order; a folder lists its children when tapped open and stays open while the sheet is closed. Changed files carry a dot, and so does a folder with changes inside; the dots come from the Changes list, so the two agree (INV-7). A link that points out of the project shows `↗` and does not open ("Outside the project"); a folder that can't be listed says "Can't read this folder" |
| **Search sheet** (left) | Search | ☰ Search | The project's text (story 3.2): a search box, run with the keyboard's search key, and two small toggles in one row under it, **`.*` Pattern** (a regular expression) and **`Aa` Match case**, both off at first and remembered on the phone. Results are grouped by file: a file row (name, folder dimmed, number of matches) with its matching lines under it (line number, the line with the match marked, wrapped); tapping the file row folds its lines away and back, and while there are results **Collapse all** and **Expand all** sit at the right end of the toggles' row; tapping a line opens the file view there with that line centred and marked (‹ back returns to the results). Searches tracked and untracked files, never `.git`, git-ignored or binary files; at most 300 lines ("Showing the first 300"); "Search stopped early" after 10 s; "Not a valid pattern" for a pattern git refuses; "Search failed" when git fails otherwise. The text and results stay while the sheet is closed. Reading only |
| **File view** (full width, over chat) | Code files in tabs | Tap a file in the Files sheet (‹ back returns to the sheet); ☰ an open file | One file at full width, read-only, with the diff's syntax colours and every second line faintly shaded. Lines wrap (no sideways scrolling) and carry no numbers unless Settings says otherwise: with Wrap lines off, a long line scrolls sideways inside the code only. It follows the agent's edits in place and keeps its scroll position; a deleted file reads "This file was deleted", a binary file or one over 512 KB "Binary or too large to show". A tab strip names every open file, in the order opened, each with ✕; closing the showing tab shows its neighbour, closing the last returns to chat. ‹ back steps back. Opened from a Search hit, that line is centred and marked, and stays marked while the file follows edits. **Editing** (story 3.3): a file opens read-only (scrolling never opens the keyboard); **✎** in the header starts editing a text file (binary, too-large and non-UTF-8 files have none; a file with mixed line endings says "Mixed line endings: read-only here" in its place), and while editing the header shows **Save** and **✕** (stop editing: unsaved edits stay, the view shows them read-only with "Unsaved edits" and **Discard**). Unsaved edits stay while Omnod is open: their tab carries a dot, ✕ on that tab asks for a second tap ("Tap ✕ again to discard them"), leaving the page asks first, and picking another project asks "Unsaved edits in N files. Switch anyway?" (switching keeps them under their project; they come back, with their tabs, when it is reopened). While the user edits, a change on disk is never poured into the editor: "The file changed on disk. Save will show both versions." Save writes the working file (line endings, final newline and mode kept) only if it is still the text the user started from, and a successful Save ends editing by itself (read-only again, ✎ back, keyboard closed; undo history kept for the next edit); then only the user's own edit is staged (accepted), so Claude's unreviewed lines in the file stay in Changes. An edit that cannot be told apart (it overlaps Claude's unstaged lines, or the file is untracked), stays in Changes tagged **yours**, with a short note. Outside git, it is written and nothing is staged. A save over a file that changed shows **both versions** (the disk's as `−`, the user's as `+`) with **Keep mine** (writes the user's text over the version shown, checked against it), **Take Claude's** (drops the draft) and **Back to editing** (editing again; the next Save is checked against the version shown); nothing is lost until the user picks. Saves make no change card. While Claude works, once the saves have been quiet for about 10 s, it gets a short note naming the files edited by hand (a quiet `told Claude: …` line in chat); while it is idle, the note goes with the user's next message. A note never starts a turn |
| **Agent quick view** (pop-over from the header) | Agents quickview | Tap the agent icon, top left | The agent's state in words, mode, model, "allow all" switch and Stop. Four modes are offered: auto, ask, accept edits, plan; never bypass or don't-ask (the user, 2026-12-11). The model list is the agent's own. The last mode and model the agent confirmed are remembered per agent and every new or resumed session starts with them (auto and the agent's default until the user picks others); plan and allow all are never remembered (the user, 2026-12-11) |
| **☰ Menu** (top right) | — | Tap ☰ | Jumps straight to Chat, Files, Search, Changes, any open file, Projects, Sessions or Settings, so the user never flicks through sheets to get somewhere |
| **Sessions** (full screen, over chat) | — | ☰ Sessions; an empty chat lists them too | The project's sessions Omnod started, newest first, each with its first prompt and a relative time ("2 h ago"); "New session" at the top; a session the agent no longer has reads "This session can't be resumed". Switching is refused while Claude works or waits |
| **Project picker** (full screen, over chat) | — | ☰ Projects; Chat opens on it with no project open | The folders in the projects root, and **New project**: a name field and Create (the keyboard's Enter creates too). Omnod makes the folder in the projects root, runs `git init` (no remote, no commit, no files of its own) and opens it, Chat ready. A refused name (the rule: 1 to 64 letters, digits, dots, dashes or underscores, starting with a letter or digit; never an existing name) is explained in words under the field and nothing is created |
| **Settings** (full screen, over chat) | — | ☰ Settings | The three text sizes (Chat, Code, Lists: A−, A+, Reset each; Settings itself never zooms), device settings such as "Keep screen on" (held only while Omnod is visible), and a **Code** group for the file view and the diff: **Wrap lines** (on at first) and **Line numbers** (off at first), kept on the phone and used by every file view and diff opened afterwards; opening Settings closes the screen that was open, which the user accepted (2026-12-12). Alternate-line shading is always on, with no setting |

**Persistent chrome:**
- **Header:** the agent icon (moves while working, still when waiting) at left, the project name, a live-change count, and ☰ at right.
- **Prompt bar** at the bottom of Chat: the text box (keyboard, or the keyboard's own dictation) and an ↑ send button. No mic button: the user left dictation to the keyboard (2026-12-11). No agent label: the user asked to save the room (2026-12-11); the placeholder names the agent, and choosing an agent lives in the agent quick view.
  - **Send becomes Stop:** while Claude works, the ↑ send button turns into ■ Stop (accessible name "Stop"); the agent quick view keeps its own Stop (the user, 2026-12-11).
  - **`@` attaches:** typing `@` in the box lists the project's files, git-changed files first; picking one adds a chip above the box. No 📎 button. In the stream the user's message shows `📎 name` chips, never the file's content (the user, 2026-12-11).
  - **`/` suggests commands:** text starting with `/` lists the agent's own commands above the bar; the command goes to the agent unchanged.

**Change cards in the stream:**
- A change card records that the file changed at that point: `✎ name +n −n`. The counts are live while that turn runs and frozen at its end, so history never shifts (the user, 2026-12-11). Live counts live in the Changes sheet and the header.
- Tapping a frozen change card opens the diff of its moment, the one its counts describe, full width with the Changes list under it for ‹ back, even after the change was accepted or committed (story 2.4). When its counts freeze, Omnod writes that moment's staged and working text into git's object store (objects only: no ref, index or working-tree change; never outside git) and the card keeps both ids. When that moment is the same as now (its staged and working versions are still the index entry and the working file), the card opens the live diff with its nod bar instead, so the change can be nodded at once (the user, 2026-12-12). Otherwise that diff says `then` in its header, has no bar and no nod bar (it is history), and offers a **now ›** button (Current diff) while the file has a live change now; Current diff opens the live diff with its nod bar. If git has pruned that version, it reads "This version is no longer available". A live card, a card from before story 2.4, a binary one and one outside git open the file's current diff. There is no "no changes" state on the card.

**Stacking:** at most one sheet, pop-over or menu is open at a time; opening one closes the others. The file view sits above Chat; sheets and the menu open above both.

## Component patterns

- **Permission and question cards** always appear at the end of the stream and stay until answered; the agent waits (INV-1).
- **Allow all** is off when a session starts; while on, each auto-allowed request leaves an `allowed: …` line in the stream (INV-2).
- **Change cards** appear once per changed file per turn (between turns, once per burst of edits until the next turn); their counts are live during that turn and frozen at its end; tapping a frozen one opens the diff of its moment (`then` in the header, no bar, no nod bar).
- **Accept and Reject** exist only in the diff's nod bar: for the whole file, or for the change in view. **Next change** steps through the file's changes one by one and wraps to the first; there is no list of changes (the user, 2026-12-11). Binary and too-large files get whole-file nods only.
- **After a nod** the view stays at the next remaining change; a whole-file nod returns to the Changes list.
- **Tool steps unfold:** a step is one line (`▸ Bash set -e`) until tapped; the tap unfolds it in place to the call's whole input (Bash the command; Edit and Write the path, then the old and new text; other tools their fields as `key: value` lines) and then its output, both monospace and wrapped, at the chat's text size. Long output is cut at about 200 lines or 20 KB with "Output cut"; an error result is marked "Error"; while the tool runs it says "Running…" and the output appears when it comes. A second tap folds it. Steps from older saved chats have no details and do not unfold. Permission cards show none of this (the user, 2026-12-12).
- **The agent icon** is the only activity indicator: no spinners, no progress bars.
- **Open files** stay in the file view's tabs until closed.
- **Find** has two places, like an editor's Explorer and Search (the user, 2026-12-12): file names in the Files sheet's name box, the files' text in the Search sheet.

## State patterns

| Situation | What the phone shows |
|---|---|
| Agent working | Icon bobs; reply text streams in word by word |
| Agent waiting for the user | Icon still; a permission or question card at the end of the stream |
| User stopped a turn | A quiet `stopped` line, not an error |
| Agent crashed mid-turn | Error card: "session ended", the agent's last error, Start again |
| Agent not installed | A plain message in chat that Claude Code was not found; no install button (INV-5) |
| Agent not signed in | "Sign in with Claude Code itself"; nothing else (INV-6) |
| No project open | Chat opens on the project picker |
| No changes | Changes sheet: "No changes since the last review" |
| Too many changes | Changes sheet: "Too many changes to list. A `.gitignore` for build folders such as node_modules helps." (git's status was over its cap); the list comes back by itself once it fits |
| Opened a folder without git | Git is set up by itself, no prompt: `git init`, and a folder that already has files gets everything staged once (`git add -A`, no commit), so only later changes show. A quiet notice reads "Set up git in <name> (no remote)". Never for a folder inside a repository, the home folder or the projects root. If git fails, "Not a git repository" stays and the notice gives git's reason |
| Server unreachable | Connection bar, `reconnecting…`; the prompt bar is disabled until the server is back |
| Resumed session gone | "This session can't be resumed" in place of the conversation |

## Interaction rules

- **Touch:** tap, and ☰ for direct jumps; no edge swipes (the user, 2026-12-11); every target at least 44px.
- **Android back** closes the topmost layer first (menu or pop-over, then sheet, then file view) and leaves Omnod only from Chat.
- **Text zoom:** pinching a text screen scales only its kind of text (80% to 200%, kept on the device), keeping the reader's place under the fingers. Three sizes (the user, 2026-12-12): **chat**; **code** (the file view and the diff share it); **lists** (Files, Search, Changes, Sessions and Projects share it). Settings never zooms; the header, prompt bar, nod bar and pop-over never zoom and the page itself does not zoom. Settings has a row per size, "Chat text size", "Code text size" and "Lists text size", each with A−, A+ and Reset for one-finger use (the user, 2026-12-11 and 2026-12-12).
- **Dictation:** left to the phone's keyboard; Omnod has no mic button and no speech recognition of its own (the user's call, 2026-12-11).
- **Reject:** acts at once, no confirmation, and shows "Rejected <what> · Undo" for about 8 s; Undo puts the working file back exactly, unless it changed since (then Undo is refused with the reason). A rejected new file is deleted. Accept acts at once without Undo.
- **Stale nods:** every nod carries what the phone was shown; if the file moved on since (the agent wrote it), nothing is written, a short notice says "The file changed. Here is the new diff." and the diff refreshes. Nodding stays allowed while the agent works (the user, 2026-12-11).
- **Never:** notifications, vibration, sounds, or pop-ups that interrupt the user.

## Tone of voice

Short, plain and calm. Name the file or action ("Claude wants to edit header.css"). No exclamation marks, no apologies, no jokes in errors. Button labels are verbs: Allow, Deny, Accept, Reject, Undo, Start again.

## Accessibility floor

WCAG 2.2 AA, chosen by the user.

- **Contrast:** text at least 4.5:1, frames and icons at least 3:1, enforced at runtime on the active theme ([DESIGN.md, Colors](DESIGN.md#colors)).
- **ARIA:** every control has an accessible name; the menu, sheets, tabs and pop-over use their proper roles and `aria-expanded` / `aria-selected` states; focus moves into an opened sheet or menu and returns to its opener on close.
- **Announcements:** a polite live region in the page reads out "waiting for you", new permission requests and "reconnecting"; this is for screen readers only, never a system notification.
- **Reduced motion:** with the system's reduced-motion setting on, the agent icon stays still and shows `working` or `waiting` in words, and sheets appear without sliding.
- **Not colour alone:** diffs carry `+`/`−`, states carry words.
- **Text size:** layout survives Android's largest font setting without hiding important text.

## Key flows

### Flow 1 — Ask, watch, nod (UJ-1)

1. The user opens Omnod; the first time, Chat shows the project picker and the user picks a project.
2. The user types or dictates "make the header sticky" and sends it.
3. The reply streams in and the agent icon bobs; a change card `✎ header.css +4 −1` appears; its counts follow the file while the turn runs and freeze at the turn's end.
4. A permission card arrives and the icon stops; the user taps **Allow** and the icon bobs again.
5. **Climax:** the icon stops for good, the cue that editing is safe; the user taps the change card and lands on the diff of `header.css` as it was then, and taps **Current diff** (or the file in the Changes sheet) for the live diff with the nod bar.
6. **✓ file** stages the whole file; or **↓ next change** steps through the changes and **✓** / **✗** nod the one in view. **Reject** puts the staged copy back and offers **Undo** for about 8 s.

Failure paths: **Deny** leaves the file untouched and the agent carries on or explains; an agent crash shows the error card with Start again; a lost server shows the connection bar and locks the prompt until it returns.

### Flow 2 — Read and fix (UJ-2)

1. The user opens ☰ → Files and taps `app.vue`; it opens full width.
2. The user taps ✎, fixes a line by hand and taps Save.
3. The edit is written and accepted on its own (staged); Claude's own unreviewed changes in the file stay in Changes. No change card: chat cards are the agent's edits. If the edit cannot be told apart from Claude's, it stays in Changes tagged "yours" (INV-7). Claude hears about it per the File view row.

Failure path: if the agent changed the file since the user started, the save is refused and both versions are shown (Keep mine, Take Claude's, Back to editing); neither is lost (INV-4).

### Flow 3 — Pick up where you left off

1. Omnod restarts and the user opens a project; its most recent session resumes by itself, with Omnod's saved copy of the conversation shown.
2. For another one: ☰ → Sessions (newest first, "New session" at the top), or the list an empty chat shows. The user taps a session; the conversation returns and the user asks on, and Claude remembers it.

Failure path: if the agent no longer has that session, Chat says "This session can't be resumed" in place of the conversation, the session is marked so in the list, and a fresh session starts. Only sessions Omnod started are listed; Omnod never reads Claude Code's own files (INV-6).

## Mockups

[wireframes/panes.html](wireframes/panes.html), option **E · Mix**, is the layout this file describes; options A to D are the rejected alternatives, kept for the record. It reads the live Omarchy theme only when served by a small local server; opened as a plain file it uses the fallback colours. This file and [DESIGN.md](DESIGN.md) win over the mockup.
