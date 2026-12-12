- source_plan: `_bmad-output/initiative-alpha/tickets/epic-nod/tickets/story-watch-the-changes-plan.md`
  summary: When `git status` output passes the size cap, the changes poller publishes nothing and the sheet shows a stale or "Looking for changes…" state.
  evidence: maybe-false; settle by opening a project with tens of thousands of untracked files (no .gitignore for node_modules) and watching the Changes sheet.
- source_plan: `_bmad-output/initiative-alpha/tickets/epic-nod/tickets/story-nod-plan.md`
  summary: Add a Vue component test setup so the nod bar's next change, wrap and outline (E02-REQ-07) are covered automatically.
  evidence: Only a headless-browser script and manual phone checks cover DiffView/NodBar today.
- source_plan: `_bmad-output/initiative-alpha/tickets/epic-read-the-code/tickets/story-browse-and-read-plan.md`
  summary: Test DiffView's real next-change wiring (chunkList, wrap) with CodeMirror mounted, not only NodBar's props and the pure helper.
  evidence: test/components/NodBar.test.ts feeds `current` back itself; a DiffView wiring regression would pass.
- source_plan: `_bmad-output/initiative-alpha/plan-cleanup-shared-types-store-sessions.md`
  summary: Loopback trust: any app on the phone can connect to 127.0.0.1:4917 and drive the agent (the Origin and Host checks stop web pages, not local apps). Fix: a per-install secret the launcher passes to the page, kept as a cookie and required on the WebSocket and the API. For the Install anywhere epic (the user, 2026-12-12).
  evidence: Found by the 2026-12-12 audit; `server/routes/_ws.ts` and `server/middleware/loopback.ts` check only the address, Origin and Host.
