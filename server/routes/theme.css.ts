// The active Omarchy theme as CSS variables, read fresh on every request.
export default defineEventHandler((event) => {
  setResponseHeader(event, 'Content-Type', 'text/css; charset=utf-8')
  setResponseHeader(event, 'Cache-Control', 'no-store')
  return currentThemeCss()
})
