// The open project's files for the `@` attachment picker: git-changed files first.
export default defineEventHandler(async () => {
  const root = sessionManager.currentProjectPath()
  if (!root) return { root: null, files: [], changed: [], truncated: false }
  return { root, ...(await listProjectFiles(root)) }
})
