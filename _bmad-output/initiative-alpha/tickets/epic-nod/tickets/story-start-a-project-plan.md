---
title: 'Start a project'
type: feature
ticket: '3'
created: '2026-12-11'
status: done
baseline_revision: 'c8c956df1f3e16495724ae3545e801e9a6f03236'
route: full
route_source: auto
risk: low
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context:
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/DESIGN.md
  - _bmad-output/initiative-alpha/ux-system-omnod-alpha/EXPERIENCE.md
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Traces:** E02-REQ-11, E02-REQ-12, OKR-1

**Problem:**
- Omnod can only open folders that already exist, so a new idea still needs a terminal to `mkdir`.
- A folder without git shows "Not a git repository", so nothing in it can be reviewed.

**Approach:**
- The project picker gets **New project**: a name field. Omnod creates the folder in the projects root, runs `git init` (no remote), and opens it.
- Opening any folder that is not inside a git repository sets git up by itself, with no prompt, and the phone shows a notice saying so (the user, 2026-12-11).

## Boundaries & Constraints

**Always:**
- **Name rule:** `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`, never an existing name. The folder is created only directly inside the projects root, with no path separators and no `..`.
- **Git setup:** `git init` only. Never add a remote, never commit, never write files outside `.git` (story rule: "git setup adds only `.git`").
- **Not inside a repo already:** a folder inside a larger repository (`rev-parse` succeeds) is never re-initialised.
- **Never auto-setup** the home folder itself or the projects root itself.
- No shell; loopback only.

**Never:**
- Templates, scaffolding, a README or `.gitignore` in the new folder.
- Deleting or renaming projects.
- Cloning from a URL (later).

## I/O & Edge-Case Matrix

| ID | Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----|----------|--------------|---------------------------|----------------|
| E02-REQ-11 | Create | Name `demo` | `<root>/demo/.git` exists with no remote; the project is open; Chat is ready | — |
| E02-REQ-11 | Bad name | `../x`, `a/b`, `.hidden`, empty, 65 characters | Refused with the rule in words; nothing is created | Inline under the field |
| E02-REQ-11 | Exists | `demo` again | "A project named demo already exists" | Nothing changes |
| E02-REQ-12 | Plain folder | Open a folder without git that has files | `git init` and `git add -A` run; the notice reads "Set up git in <name> (no remote)"; Changes shows "No changes since the last review" | If `git init` fails, "Not a git repository" stays and the notice gives git's reason |
| E02-REQ-12 | Inside a repo | Open a subfolder of a repository | No init, no notice | — |
| E02-REQ-12 | Home or root | The projects root is `~` and the user opens… (the root itself is never listed) | Never auto-initialised | — |

**Decision (the user, 2026-12-11):** when git is set up in a folder that already has files, Omnod stages everything once (`git add -A`, no commit), so the existing files count as reviewed and only later changes show. A new, empty project has nothing to stage.

</frozen-after-approval>

## Code Map

- `server/api/projects.get.ts` -- `projectsRoot()` (OMNOD_PROJECTS, else `~/code`, else `~`). Export it so the server can create folders in it.
- `server/utils/sessions.ts` `openProject(path)` -- the place to ensure git before the watcher starts. The hello carries `project`.
- `server/utils/git.ts` -- `git()` / `gitWrite()`, no shell. `changes.ts` `gitPrefix(root)` returns null outside a repository.
- `server/routes/_ws.ts` `case 'open'` -- add `create_project {name}`, which replies with an error or opens the project.
- `app/components/ProjectPicker.vue` -- the list and pick. Add a New project row: a text field plus a Create button, with the error shown inline.
- `app/composables/useOmnod.ts` -- the notice mechanism from 2.2's Undo notice; reuse it for "Set up git…".
- New: `server/utils/projects.ts` (`createProject`, `ensureGit`).

## Tasks & Acceptance

**Execution:**
- [x] `server/utils/projects.ts` -- `createProject(name)` (validate, `mkdir` without `recursive`, `git init`, open) and `ensureGit(dir)` (skip when `gitPrefix` succeeds or `dir` is home or the root; otherwise `git init`, then `git add -A`, and report it) -- E02-REQ-11/12
- [x] `server/api/projects.get.ts` -- move `projectsRoot` to `projects.ts` and import it
- [x] `server/utils/sessions.ts`, `server/routes/_ws.ts` -- `ensureGit` on open, a `notice` message, and `create_project`
- [x] `app/components/ProjectPicker.vue`, `useOmnod.ts` -- the New project row (name field, Create, inline error; the keyboard's Enter creates), and the notice
- [x] `test/projects.test.ts` (temp roots: every matrix row), plus one e2e case in `test/server.test.ts`
- [x] `EXPERIENCE.md` -- New project in the project picker row; the auto-git notice in State patterns

**Acceptance Criteria:**
- E02-REQ-11: WHEN the user creates a project on the phone, Omnod shall open it with git set up and the Changes sheet showing "No changes since the last review".

## Implementation Notes

- `createProject` validates, `mkdir`s and runs `git init`; the `create_project` handler in `_ws.ts` then calls `openProject`, so `projects.ts` never imports `sessions.ts` (no import cycle). A failed init removes the empty folder again. `expandPath` moved to `projects.ts` with `projectsRoot`.
- `openProject` is now async (it awaits `ensureGit`); the INV-1 busy check runs before and again after git setup. The tests await it.
- `ensureGit` also skips `/` and any folder that has a `.git` of its own (never re-initialise). `git add -A` gets a 60 s timeout; if it fails the notice says git was set up but staging failed, with git's reason.
- The phone shows the `notice` message in the nods' quiet note line (`showNodNote`, about 5 s). A refused New project comes back as an `error` tagged `refused: 'create'` and shows under the name field.

## Plan Change Log

## Review Triage Log

### Pass 1 (quick), 2026-12-11

| # | Finding | Verdict | Route | Evidence / action |
|---|---|---|---|---|
| 1 | Creating while the agent is busy leaves the folder behind | medium | patch | `mkdir` and `git init` run before the INV-1 refusal in `openProject` |
| 2 | Git can be set up with no notice when the open is then refused | medium | patch | The notice is sent only on the success path, after the second refusal check |
| 3 | Any `rev-parse` failure counts as "not a repo", which can nest a repo (safe.directory, timeout) | high | patch | `git()` ignores stderr; `gitPrefix` is null on every failure |
| 4 | A timed-out `git add -A` can leave `.git/index.lock` | medium | patch | Found by the coordinator: the 60 s kill |
| 5 | `createError` survives a successful open | low | patch | Cleared only on input or create |
| 6 | Names are trimmed before the rule | low | reject | Harmless for path safety; the phone trims too |
| 7 | Matrix gaps: failed-init and busy cases untested end to end | low | patch | Tests come with fixes 1–3 |

## Design Notes

- **Ensure git, then watch.** `ensureGit` runs in `openProject` before the change watcher starts, so the first poll already sees a repository.

