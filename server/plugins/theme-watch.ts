// Best-effort: tell open pages when the Omarchy theme changes. fs.watch only, no polling (battery).
import { watch, type FSWatcher } from 'node:fs'
import { dirname } from 'node:path'

export default defineNitroPlugin((nitroApp) => {
  const watchers: FSWatcher[] = []
  let timer: ReturnType<typeof setTimeout> | null = null
  const changed = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => { timer = null; hub.broadcast({ t: 'theme' }) }, 300)
  }
  const dir = themeDir()
  // `current/theme` is swapped as a whole on a theme switch, so watch its parent too.
  for (const d of [dir, dirname(dir)]) {
    try {
      const w = watch(d, { persistent: false }, changed)
      w.on('error', () => w.close())
      watchers.push(w)
    } catch { /* not there or not watchable: focus still refreshes the theme */ }
  }
  nitroApp.hooks.hook('close', () => {
    for (const w of watchers) w.close()
    if (timer) clearTimeout(timer)
    stopAll()
  })
})
