// Lists the subfolders of the projects root: OMNOD_PROJECTS, else ~/code, else ~.
import { readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

function projectsRoot(env: NodeJS.ProcessEnv = process.env): string {
  const candidates = [env.OMNOD_PROJECTS && expandPath(env.OMNOD_PROJECTS), join(homedir(), 'code'), homedir()]
  for (const c of candidates) {
    if (!c) continue
    try {
      if (statSync(c).isDirectory()) return c
    } catch { /* try the next one */ }
  }
  return homedir()
}

export default defineEventHandler(() => {
  const root = projectsRoot()
  let projects: { name: string, path: string }[] = []
  try {
    projects = readdirSync(root, { withFileTypes: true })
      .filter(d => !d.name.startsWith('.'))
      .filter((d) => {
        if (d.isDirectory()) return true
        if (!d.isSymbolicLink()) return false
        try { return statSync(join(root, d.name)).isDirectory() } catch { return false }
      })
      .map(d => ({ name: d.name, path: join(root, d.name) }))
      .sort((a, b) => a.name.localeCompare(b.name))
  } catch { /* unreadable root: empty list */ }
  return { root, projects, current: helloMessage().project?.path ?? null }
})
