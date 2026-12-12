// Lists the subfolders of the projects root (projects.ts: OMNOD_PROJECTS, else ~/code, else ~).
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { projectsRoot } from '../utils/projects'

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
  return { root, projects, current: sessionManager.helloMessage().project?.path ?? null }
})
