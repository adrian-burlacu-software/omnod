// The connected phone pages. Every message is `{t, ...}` JSON.
export interface HubPeer { id: string, send: (data: string) => unknown }

const peers = new Map<string, HubPeer>()

export const hub = {
  add(p: HubPeer) { peers.set(p.id, p) },
  remove(id: string) { peers.delete(id) },
  get size() { return peers.size },
  send(p: HubPeer, msg: unknown) {
    try { p.send(JSON.stringify(msg)) } catch { /* peer went away */ }
  },
  broadcast(msg: unknown) {
    const data = JSON.stringify(msg)
    for (const p of peers.values()) {
      try { p.send(data) } catch { /* peer went away */ }
    }
  },
}
