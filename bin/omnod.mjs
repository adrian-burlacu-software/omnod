#!/usr/bin/env node
// Omnod launcher: binds the built server to 127.0.0.1 only (INV-8), then prints the URL.
import { accessSync, constants, existsSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { connect } from 'node:net'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { delimiter, dirname, join } from 'node:path'

const args = process.argv.slice(2)
let port = Number(process.env.OMNOD_PORT) || 4917
let open = !['1', 'true', 'yes'].includes(String(process.env.OMNOD_NO_OPEN || '').toLowerCase())
for (let i = 0; i < args.length; i++) {
  const a = args[i]
  if (a === '--port' || a === '-p') port = Number(args[++i])
  else if (a.startsWith('--port=')) port = Number(a.slice(7))
  else if (a === '--no-open') open = false
  else if (a === '--help' || a === '-h') {
    console.log('Usage: omnod [--port <number>] [--no-open]\n  --port     default 4917; always bound to 127.0.0.1\n  --no-open  do not open the app (also OMNOD_NO_OPEN=1)')
    process.exit(0)
  }
}
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('omnod: --port must be a number from 1 to 65535')
  process.exit(2)
}

// Loopback only, whatever the environment says.
process.env.HOST = '127.0.0.1'
process.env.NITRO_HOST = '127.0.0.1'
process.env.PORT = String(port)
process.env.NITRO_PORT = String(port)

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const entry = join(root, '.output', 'server', 'index.mjs')
if (!existsSync(entry)) {
  console.error('omnod: no build found. Run `npm run build` first.')
  process.exit(1)
}
// Never open a browser from tests.
if (process.env.VITEST || process.env.NODE_ENV === 'test' || process.env.CI) open = false

await import(pathToFileURL(entry).href)

const url = `http://localhost:${port}/`

/** Resolves true once something accepts connections on 127.0.0.1:port, false after ~10 s. */
async function waitForPort(timeoutMs = 10000) {
  const until = Date.now() + timeoutMs
  while (Date.now() < until) {
    const ok = await new Promise((res) => {
      const sock = connect({ host: '127.0.0.1', port })
      sock.once('connect', () => { sock.destroy(); res(true) })
      sock.once('error', () => { sock.destroy(); res(false) })
    })
    if (ok) return true
    await new Promise(r => setTimeout(r, 200))
  }
  return false
}

const executable = (p) => { try { accessSync(p, constants.X_OK); return true } catch { return false } }
function opener() {
  const omnihome = '/etc/phoshdroid/complete/omnihome-open-url.sh'
  if (executable(omnihome)) return omnihome
  for (const dir of (process.env.PATH || '').split(delimiter)) {
    if (dir && executable(join(dir, 'xdg-open'))) return join(dir, 'xdg-open')
  }
  return null
}

/** Opens the app (the installed PWA when there is one). Never stops the server on failure. */
function openApp() {
  const cmd = opener()
  if (!cmd) return
  try {
    const child = spawn(cmd, [url], { detached: true, stdio: 'ignore' })
    child.on('error', () => { /* could not open: the URL is printed */ })
    child.unref()
  } catch { /* could not open: the URL is printed */ }
}

const up = await waitForPort()
console.log(`Omnod is running at ${url} (loopback only)`)
if (up && open) openApp()
