// INV-8: refuse any request that does not come from this phone.
export default defineEventHandler((event) => {
  const addr = event.node.req.socket?.remoteAddress
  const host = getRequestHeader(event, 'host')
  if (!isLoopback(addr) || !isLoopbackHost(host)) {
    setResponseStatus(event, 403)
    return 'Forbidden'
  }
})
