// The one WebSocket to the phone. The server is the source of truth; the page only renders.
const queues = new Map<string, Promise<void>>()
/** Each phone's running text search (story 3.2): a newer one stops it. */
const searches = new Map<string, AbortController>()
const stopSearch = (peerId: string) => { searches.get(peerId)?.abort(); searches.delete(peerId) }

export default defineWebSocketHandler({
  upgrade(request) {
    // INV-8: a web page on another origin (or a rebinding hostname) may not drive the agent.
    const origin = request.headers.get('origin')
    const host = request.headers.get('host')
    if (!isLoopbackOrigin(origin) || !isLoopbackHost(host)) {
      throw new Response('Forbidden', { status: 403 })
    }
  },

  async open(peer) {
    if (!isLoopback(peer.remoteAddress)) {
      peer.close(1008, 'loopback only')
      return
    }
    hub.add(peer)
    changeWatcher.sync()
    await sessionManager.refreshAgent()
    hub.send(peer, sessionManager.helloMessage())
  },

  message(peer, message) {
    // Each peer's messages are handled one at a time, in the order sent: a prompt waiting on its
    // attachments is never overtaken by the next one.
    const text = message.text()
    const prev = queues.get(peer.id) ?? Promise.resolve()
    const next = prev.then(() => handle(peer, text)).catch(() => { /* one bad message never blocks the next */ })
    queues.set(peer.id, next)
    next.then(() => { if (queues.get(peer.id) === next) queues.delete(peer.id) })
  },

  close(peer) { drop(peer.id) },
  error(peer) { drop(peer.id) },
})

/** A phone went away (closed or failed): everything kept for it goes, and polling stops with the last one. */
function drop(peerId: string) {
  stopSearch(peerId)
  hub.remove(peerId)
  changeWatcher.unsubscribe(peerId)
  fileWatcher.unsubscribe(peerId)
  changeWatcher.sync()
}

async function handle(peer: Parameters<typeof hub.send>[0], raw: string) {
  let m: any
  try {
    m = JSON.parse(raw)
  } catch {
    return
  }
  if (!m || typeof m !== 'object' || typeof m.t !== 'string') return
  const fail = (text: string) => hub.send(peer, { t: 'error', message: text })
  // A refused prompt is tagged so the phone can put the text and chips back.
  const refuse = (text: string) => hub.send(peer, { t: 'error', message: text, refused: 'prompt' })
  const s = sessionManager.currentSession()

  switch (m.t) {
    case 'open': {
      const err = await sessionManager.openProject(m.path)
      if (err) fail(err)
      break
    }
    case 'create_project': {
      // E02-REQ-11: a new folder in the projects root with git set up, then opened. A refusal is
      // tagged so the phone shows it under the name field.
      const err = await sessionManager.createAndOpenProject(m.name)
      if (err) hub.send(peer, { t: 'error', message: err, refused: 'create' })
      break
    }
    case 'prompt': {
      const state = sessionManager.agentState()
      if (state === 'not-found') return refuse('Claude Code was not found.')
      if (state === 'signed-out') return refuse('Sign in with Claude Code itself.')
      if (!s) return refuse('Pick a project first.')
      if (typeof m.text !== 'string' || !m.text.trim()) return
      if (m.text.length > 100_000) return refuse('That message is too long.')
      if (!s.alive) return refuse('The session has ended. Tap Start again.')
      // A resumed session may still turn out gone: the prompt waits until the agent has answered.
      if (s.starting) return refuse('The session is still starting. Send again in a moment.')
      // E01-REQ-10: only files inside the open project, read and checked here.
      const att = await readAttachments(s.cwd, m.attachments)
      if (!att.ok) return refuse(att.error)
      // The project may have switched, or the session ended, while the files were read.
      if (sessionManager.currentSession() !== s) return refuse('The project changed before the message was sent.')
      if (!s.alive) return refuse('The session has ended. Tap Start again.')
      if (s.starting) return refuse('The session is still starting. Send again in a moment.')
      if (!s.prompt(m.text, att.files)) refuse('The message could not be sent.')
      break
    }
    case 'mode':
      if (!s?.alive) return fail('There is no running session.')
      if (!s.setMode(m.mode)) fail('That mode is not offered.')
      break
    case 'model':
      if (!s?.alive) return fail('There is no running session.')
      if (!s.setModel(m.model)) fail('That model is not offered.')
      break
    case 'allow_all':
      if (s && typeof m.on === 'boolean') s.setAllowAll(m.on)
      break
    case 'stop':
      if (s) s.interrupt()
      break
    case 'allow':
    case 'deny':
      if (s && typeof m.id === 'string') s.answerPermission(m.id, m.t === 'allow')
      break
    case 'answer':
      if (s && typeof m.id === 'string' && m.answers && typeof m.answers === 'object')
        s.answerQuestion(m.id, m.answers)
      break
    case 'restart': {
      const err = sessionManager.restartSession()
      if (err) fail(err)
      break
    }
    case 'resume': {
      const err = sessionManager.resumeSession(m.id)
      if (err) fail(err)
      break
    }
    case 'new_session': {
      const err = sessionManager.newSession()
      if (err) fail(err)
      break
    }
    case 'diff':
      if (m.at !== undefined && m.at !== null) {
        // Story 2.4: a change card's moment, once (no subscription): read-only history. A live
        // diff this phone had open stops, so its updates never land on the then-diff.
        changeWatcher.unsubscribe(peer.id)
        if (typeof m.path !== 'string' || m.path.length > 4096) return fail('That file is outside the project.')
        hub.send(peer, await readThenDiff(sessionManager.currentProjectPath(), m.path, m.at))
        break
      }
      // E02-REQ-03: this phone gets the file's staged and working copies now and on every change.
      await changeWatcher.subscribe(peer, m.path)
      break
    case 'diff_close':
      changeWatcher.unsubscribe(peer.id)
      break
    case 'ls':
      // E03-REQ-01: one folder of the open project, read when the phone opens it.
      hub.send(peer, await lsMessage(sessionManager.currentProjectPath(), m.dir))
      break
    case 'read':
      // E03-REQ-02: this phone gets the file now and again whenever it changes. Read-only.
      await fileWatcher.subscribe(peer, m.path)
      break
    case 'search': {
      // E03-REQ-05: the project's text, read-only. Not awaited: a slow search (up to 10 s) never
      // holds up this phone's next message; its `rid` lets the phone drop a reply it no longer wants.
      stopSearch(peer.id)
      const ac = new AbortController()
      searches.set(peer.id, ac)
      searchMessage(sessionManager.currentProjectPath(), m, ac.signal)
        .then((r) => { if (!ac.signal.aborted) hub.send(peer, r) })
        .catch(() => { if (!ac.signal.aborted) hub.send(peer, { t: 'search', rid: typeof m.rid === 'number' ? m.rid : undefined, q: typeof m.q === 'string' ? m.q : '', regex: m.regex === true, matchCase: m.matchCase === true, hits: [], capped: false, stopped: false, failed: true }) })
        .finally(() => { if (searches.get(peer.id) === ac) searches.delete(peer.id) })
      break
    }
    case 'read_close':
      fileWatcher.unsubscribe(peer.id)
      break
    case 'nod':
    case 'undo': {
      // E02-REQ-05..10: the reply comes after the new list and diff, so the phone keeps its place.
      // Always a reply, even when the nod fails: the phone's nod bar waits for it.
      let r: Awaited<ReturnType<typeof nodMessage>>
      try {
        r = await (m.t === 'nod' ? nodMessage(m) : undoMessage(m))
      } catch {
        r = { ok: false, message: m.t === 'nod' ? 'The nod failed. Nothing may have changed; check the diff.' : 'Undo failed.' }
      }
      hub.send(peer, { t: m.t, rid: typeof m.rid === 'number' ? m.rid : undefined, ...r })
      break
    }
    case 'save': {
      // Story 3.3 (E03-REQ-06..08): a hand edit, checked against the text it started from (INV-4).
      // Always a reply, even when the save fails: the phone's Save waits for it.
      const root = sessionManager.currentProjectPath()
      let r: Awaited<ReturnType<typeof saveMessage>>
      try {
        r = await saveMessage(root, m)
      } catch {
        r = { ok: false, message: 'The file could not be saved.' }
      }
      // The agent hears about it while it works, or with the next message (the user, 2026-12-12).
      if (r.ok && r.changed !== false && typeof m.path === 'string' && sessionManager.currentProjectPath() === root) sessionManager.currentSession()?.noteHandEdit(m.path)
      hub.send(peer, { t: 'save', rid: typeof m.rid === 'number' ? m.rid : undefined, path: typeof m.path === 'string' ? m.path : '', ...r })
      break
    }
    case 'recheck':
      sessionManager.refreshAgent(true).then(() => hub.send(peer, sessionManager.helloMessage()))
      break
  }
}
