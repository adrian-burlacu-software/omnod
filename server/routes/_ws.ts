// The one WebSocket to the phone. The server is the source of truth; the page only renders.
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
    await refreshAgent()
    hub.send(peer, helloMessage())
  },

  message(peer, message) {
    let m: any
    try {
      m = JSON.parse(message.text())
    } catch {
      return
    }
    if (!m || typeof m !== 'object' || typeof m.t !== 'string') return
    const fail = (text: string) => hub.send(peer, { t: 'error', message: text })
    const s = currentSession()

    switch (m.t) {
      case 'open': {
        const err = openProject(m.path)
        if (err) fail(err)
        break
      }
      case 'prompt': {
        const state = agentState()
        if (state === 'not-found') return fail('Claude Code was not found.')
        if (state === 'signed-out') return fail('Sign in with Claude Code itself.')
        if (!s) return fail('Pick a project first.')
        if (typeof m.text !== 'string' || !m.text.trim()) return
        if (m.text.length > 100_000) return fail('That message is too long.')
        if (!s.alive) return fail('The session has ended. Tap Start again.')
        if (!s.prompt(m.text)) fail('The message could not be sent.')
        break
      }
      case 'allow':
      case 'deny':
        if (s && typeof m.id === 'string') s.answerPermission(m.id, m.t === 'allow')
        break
      case 'answer':
        if (s && typeof m.id === 'string' && m.answers && typeof m.answers === 'object')
          s.answerQuestion(m.id, m.answers)
        break
      case 'restart': {
        const err = restartSession()
        if (err) fail(err)
        break
      }
      case 'recheck':
        refreshAgent(true).then(() => hub.send(peer, helloMessage()))
        break
    }
  },

  close(peer) {
    hub.remove(peer.id)
  },

  error(peer) {
    hub.remove(peer.id)
  },
})
