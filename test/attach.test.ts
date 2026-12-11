// E01-REQ-10: project files for the `@` picker and the safe read of an attachment.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listProjectFiles, MAX_ATTACHMENT_BYTES, readAttachment, readAttachments } from '../server/utils/attach'

function project() {
  const root = mkdtempSync(join(tmpdir(), 'omnod-attach-'))
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src', 'app.vue'), '<template>hi</template>\n')
  return root
}

const git = (cwd: string, ...args: string[]) => {
  const r = spawnSync('git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' })
  if (r.status !== 0) throw new Error(r.stderr)
}
const hasGit = spawnSync('git', ['--version']).status === 0

describe('readAttachment', () => {
  it('reads a project text file', async () => {
    const root = project()
    expect(await readAttachment(root, 'src/app.vue')).toEqual({ ok: true, path: 'src/app.vue', text: '<template>hi</template>\n' })
  })

  it('refuses a path escape', async () => {
    const root = project()
    for (const p of ['../../etc/passwd', '/etc/passwd', 'src/../../x', '..']) {
      const r = await readAttachment(root, p)
      expect(r.ok, p).toBe(false)
    }
    expect(await readAttachment(root, '../../etc/passwd')).toMatchObject({ ok: false, error: expect.stringMatching(/outside the project/) })
  })

  it('reads a root file whose name starts with two dots, such as ..env', async () => {
    const root = project()
    writeFileSync(join(root, '..env'), 'A=1')
    expect(await readAttachment(root, '..env')).toEqual({ ok: true, path: '..env', text: 'A=1' })
    expect(await readAttachment(root, '../..env')).toMatchObject({ ok: false })
  })

  it('refuses a symlink that leads out of the project, allows one that stays inside', async () => {
    const root = project()
    const outside = mkdtempSync(join(tmpdir(), 'omnod-outside-'))
    writeFileSync(join(outside, 'secret.txt'), 'secret')
    symlinkSync(join(outside, 'secret.txt'), join(root, 'link.txt'))
    symlinkSync(outside, join(root, 'linkdir'))
    symlinkSync(join(root, 'src', 'app.vue'), join(root, 'inner.vue'))
    expect(await readAttachment(root, 'link.txt')).toMatchObject({ ok: false, error: 'link.txt is outside the project.' })
    expect(await readAttachment(root, 'linkdir/secret.txt')).toMatchObject({ ok: false })
    expect(await readAttachment(root, 'inner.vue')).toMatchObject({ ok: true })
  })

  it('refuses folders, missing files, binary and oversized files', async () => {
    const root = project()
    writeFileSync(join(root, 'bin.dat'), Buffer.from([0x41, 0x00, 0x42]))
    writeFileSync(join(root, 'bad.txt'), Buffer.from([0xff, 0xfe, 0xfd]))
    writeFileSync(join(root, 'big.txt'), 'a'.repeat(MAX_ATTACHMENT_BYTES + 1))
    writeFileSync(join(root, 'cap.txt'), 'a'.repeat(MAX_ATTACHMENT_BYTES))
    expect(await readAttachment(root, 'src')).toMatchObject({ ok: false, error: 'src is not a file.' })
    expect(await readAttachment(root, 'nope.txt')).toMatchObject({ ok: false, error: 'nope.txt was not found.' })
    expect(await readAttachment(root, 'bin.dat')).toMatchObject({ ok: false, error: 'bin.dat is not a text file.' })
    expect(await readAttachment(root, 'bad.txt')).toMatchObject({ ok: false, error: 'bad.txt is not a text file.' })
    expect(await readAttachment(root, 'big.txt')).toMatchObject({ ok: false, error: expect.stringMatching(/too big/) })
    expect(await readAttachment(root, 'cap.txt')).toMatchObject({ ok: true })
    expect(await readAttachment(root, 42)).toMatchObject({ ok: false })
  })

  it('readAttachments stops at the first refusal and caps the count', async () => {
    const root = project()
    expect(await readAttachments(root, ['src/app.vue', '../x'])).toMatchObject({ ok: false })
    expect(await readAttachments(root, Array.from({ length: 11 }, (_, i) => `f${i}`))).toMatchObject({ ok: false, error: 'Attach at most 10 files.' })
    expect(await readAttachments(root, undefined)).toEqual({ ok: true, files: [] })
    expect(await readAttachments(root, 'src/app.vue')).toMatchObject({ ok: false })
  })
})

describe('listProjectFiles', () => {
  it('walks a plain folder, skipping .git, node_modules and dot-folders, within the cap', async () => {
    const root = project()
    mkdirSync(join(root, 'node_modules', 'x'), { recursive: true })
    writeFileSync(join(root, 'node_modules', 'x', 'i.js'), '')
    mkdirSync(join(root, '.cache'))
    writeFileSync(join(root, '.cache', 'c'), '')
    writeFileSync(join(root, 'README.md'), '')
    const r = await listProjectFiles(root)
    expect(r.files).toEqual(['README.md', 'src/app.vue'])
    expect(r.changed).toEqual([])
    const capped = await listProjectFiles(root, 1)
    expect(capped.files).toHaveLength(1)
    expect(capped.truncated).toBe(true)
  })

  it.runIf(hasGit)('in a git repo lists changed files first: modified, added, untracked', async () => {
    const root = project()
    writeFileSync(join(root, 'a.txt'), 'a')
    writeFileSync(join(root, 'z.txt'), 'z')
    writeFileSync(join(root, '.gitignore'), 'ignored.txt\n')
    git(root, 'init', '-q')
    git(root, 'add', '.')
    git(root, 'commit', '-q', '-m', 'base')
    rmSync(join(root, 'a.txt'))                            // committed, then deleted: not listed
    writeFileSync(join(root, 'z.txt'), 'changed')        // modified
    writeFileSync(join(root, 'new-added.txt'), 'n')
    git(root, 'add', 'new-added.txt')                      // added
    writeFileSync(join(root, 'untracked.txt'), 'u')        // untracked
    writeFileSync(join(root, 'ignored.txt'), 'i')          // ignored: not listed
    writeFileSync(join(root, 'gone.txt'), 'g')
    git(root, 'add', 'gone.txt')
    rmSync(join(root, 'gone.txt'))                         // added, then deleted from disk: not listed
    const r = await listProjectFiles(root)
    expect(r.files).not.toContain('gone.txt')
    expect(new Set(r.changed)).toEqual(new Set(['z.txt', 'new-added.txt', 'untracked.txt']))
    expect(new Set(r.files.slice(0, 3))).toEqual(new Set(r.changed))
    expect(r.files.slice(3)).toEqual(['.gitignore', 'src/app.vue'])
    expect(r.files).not.toContain('a.txt')
    expect(r.files).not.toContain('ignored.txt')
  })

  it.runIf(hasGit)('in a subfolder of a repo, paths are relative to the project', async () => {
    const repo = mkdtempSync(join(tmpdir(), 'omnod-repo-'))
    const root = join(repo, 'proj')
    mkdirSync(join(root, 'src'), { recursive: true })
    writeFileSync(join(root, 'src', 'a.ts'), 'a')
    writeFileSync(join(repo, 'outside.txt'), 'o')
    git(repo, 'init', '-q')
    git(repo, 'add', '.')
    git(repo, 'commit', '-q', '-m', 'base')
    writeFileSync(join(root, 'src', 'a.ts'), 'b')
    writeFileSync(join(repo, 'outside.txt'), 'changed')
    const r = await listProjectFiles(root)
    expect(r.changed).toEqual(['src/a.ts'])
    expect(r.files).toEqual(['src/a.ts'])
  })
})
