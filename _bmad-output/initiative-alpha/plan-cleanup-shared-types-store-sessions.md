---
title: 'Cleanup: shared wire types, non-blocking chat saves, a session manager object'
type: refactor
ticket: ''
created: '2026-12-12'
status: done
baseline_revision: '0cab1c04c8a3d654cb86212454762f919e95fd4d'
route: full
route_source: auto
risk: medium
review: quick
review_source: pinned
lenses_ran: [quick]
review_loop_iteration: 0
context: []
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** An audit (run by the user's own Claude inside Omnod, 2026-12-12) found the message types declared twice (server and phone, already drifting), chat saves that block the server while Claude streams, and session state as module-level globals that a second agent or project could not share.

**Approach:** Three refactors with no visible change: one shared definition of the wire types; non-blocking, single-flight transcript and store writes; the session state of `sessions.ts` as an object passed to its users. Also drop the unused `labelSession`. Success: the full suite, typecheck and build pass unchanged in behaviour; a long streaming chat no longer stalls on saves.

## Boundaries & Constraints

**Always:**
- Decision (the user, 2026-12-12): shared types now; non-blocking saves now; the session-manager refactor now (not deferred to the Several agents epic).
- Decision (the user, 2026-12-12): the loopback-trust issue (any phone app can reach 127.0.0.1:4917) is left for later; it is recorded in `deferred-work.md` for the Install anywhere epic. Do not change auth here.
- No behaviour change: every existing test keeps passing unchanged (moving imports is fine; changing expectations is not, unless a test asserted the drift itself).
- Saves stay atomic (temp + rename), mode 0600, in the same files and format; at most one write per file in flight, the newest content wins, nothing lost at shutdown (flush on exit).
- One project and one phone still behave exactly as today.

**Never:** New features; auth or the Origin check; changing the wire protocol's shape (only where the two copies disagree, settle on what the server sends).

</frozen-after-approval>

## Code Map

- Wire types: `server/utils/session.ts` (`Item`, `Card`, `Wire`, `Question`, `ChangeSnapshot`, `SessionInfo`…), `server/utils/changes.ts` (`ChangedFile`, `Changes`), `server/utils/tree.ts` (`ReadMessage`, `TreeEntry`), search/save message types; the phone's copies in `app/composables/useOmnod.ts`. `shared/order.ts` already exists and is imported by both sides — put the types in `shared/wire.ts` (type-only, no runtime code), import from both. Known drift: `binary?: true` vs `binary?: boolean`.
- Store: `server/utils/store.ts` (`writeAtomic` sync, line ~43; sessions, transcripts, settings), its callers in `sessions.ts` (transcript saved every ~1.5 s while streaming). Make writes async with a per-file single-flight queue (coalesce: keep only the latest pending content); `flush()` awaited on shutdown (`bin/omnod.mjs` / Nitro close hook) and in tests.
- Session state: `server/utils/sessions.ts` module globals (session map, current project, agent state, watcher wiring) and `server/routes/_ws.ts` reaching into them. Wrap into a `SessionManager` class with one default instance exported; `_ws.ts`, `server/api/*`, and the watchers use the instance. Keep exported function names as thin wrappers only if that avoids churn in tests; prefer updating callers.
- `labelSession` in `store.ts`: unused, remove.
- The audit fixes (nod into a removed folder, typing during a save, prompt sent before shown, `_ws.ts` `drop()`) are committed (71b37e6); keep them.

## Tasks & Acceptance

**Execution:**
- [x] `shared/wire.ts` + both sides import it; delete the phone's duplicates.
- [x] `server/utils/store.ts` -- async single-flight atomic writes, `flush()`; callers and shutdown.
- [x] `server/utils/sessions.ts` -> `SessionManager`; `_ws.ts`, `server/api/*`, tests.
- [x] remove `labelSession`.
- [x] `_bmad-output/initiative-alpha/deferred-work.md` -- the loopback-trust entry (any app on the phone can connect; fix: a per-install secret the launcher passes, kept as a cookie).
- [x] Tests: store (coalescing, ordering, flush, atomic on failure).

**Acceptance Criteria:**
- WHEN the full suite, typecheck and build run, they shall pass with no behaviour change.
- WHILE a long chat streams, saving shall not block the server.

## Implementation Notes

- Wire types: `shared/wire.ts` (types only). Each server module that declared one now imports it and re-exports it under the same name (no import churn elsewhere; one re-export per name, so Nitro's auto-imports see no duplicates). The phone re-exports them from `useOmnod.ts`; its state-only shapes are derived (`OpenFile = Omit<ReadMessage, 't'>`, `Diff = Omit<DiffMessage, 't' | 'at' | 'binary'> & { binary?: boolean }`, since the page stores `binary: false`; `SaveReply = SaveResult`, `NodReply = NodResult`, `Changes = ChangesState`). Drift settled on the server's shapes: `true`-only flags, `SessionInfo.starting` required.
- Store: per-file slot with the newest content (`latest`, which reads see at once, so read-modify-write sequences like record then touch never lose an update), one write in flight, one waiting (replaced by newer saves, whose callers share its result). Transcript removal goes through the same queue (null content), so a dropped session's transcript is not recreated by a queued save. A failed write drops the slot when nothing newer waits: reads fall back to the file on disk, as before. Public writers now return `Promise<boolean>`; `flushStore()` waits for all, including writes queued in reaction to one that just landed.
- Callers: the transcript saver clears `changed` at once and sets it again on failure, and hands the store a producer (the chat is copied and serialised only when its write starts, so a replaced save costs nothing). A new session counts as recorded (transcript saved, list broadcast) only once its entry is on disk: on a failed write, `sessionOnDisk` waits for the file's queue and checks the disk. `SessionManager` uses the process's one `changeWatcher`. `stopAll()` queues every save and returns `flushStore()`; a new `server/plugins/sessions.ts` awaits it in Nitro's close hook (moved out of `theme-watch.ts`).
- JSON.stringify of a transcript still runs on the event loop (unavoidable without a worker); the file I/O no longer does.
- Tests: store tests await the writers (expectations unchanged); session tests call `sessionManager.*`.

## Plan Change Log

## Review Triage Log

**Pass 1 (quick lens):** high 0, medium 2, low 4, false 0, maybe-false 0; 1 rejected.

| # | Finding | Verdict | Route | Evidence / action |
|---|---------|---------|-------|-------------------|
| 1 | A failed sessions.json write can leave an orphan transcript (recorded before the write lands) | medium | patch | Behaviour change vs before. Count a session recorded only once its write succeeded, as before; flush its transcript only then |
| 2 | A failed record whose entry still reached disk through a later write loses "recorded" | low | patch | On a false result, wait for the queue and check the file on disk before un-recording |
| 3 | Tests don't await `stopAll()`; review-9 assertion can pass vacuously | low | patch | Await it in the test and the afterEach hooks |
| 4 | Every save still stringifies the whole chat on the event loop, even saves later replaced | medium | patch | Build the content lazily when the write starts, so a replaced save is never serialised; full off-thread serialisation (worker / append-only format) left for later and told to the user |
| 5 | `SessionManager` takes a watcher it can't honour (`_ws.ts`, nod, save, tree use the global) | low | patch | Drop the parameter; the watcher is one per process, said in a comment |
| 6 | A failed write's content is shown, then vanishes | low | reject | Needs a failing disk write; retrying adds real complexity; before, the same content was lost too |

## Verification

**Commands:**
- `npm test` -- expected: all pass (a refactor touching most server files justifies the full suite)
- `npm run typecheck` -- expected: clean
- `npm run build` -- expected: success
