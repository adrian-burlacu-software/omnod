// Shutdown: every session stops and every chat's save is on disk before the server exits (Nitro
// awaits its close hook on SIGTERM and SIGINT).
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('close', () => sessionManager.stopAll())
})
