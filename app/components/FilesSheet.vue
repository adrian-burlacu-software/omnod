<script setup lang="ts">
// The Files sheet (E03-REQ-01), from the left: the project tree, one folder listed when it is
// opened. Folders first, then files, by name (the server sorts, as the Changes list does). Changed
// files carry a live dot from the Changes list itself, so the two always agree (INV-7); a folder
// with changes inside carries one too. A link out of the project shows ↗ and is not opened.
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useOmnod, type Changes, type Listing, type TreeEntry } from '~/composables/useOmnod'

const props = defineProps<{
  tree: Readonly<Record<string, Listing>>
  expanded: Readonly<Record<string, true>>
  changes: Changes | null
  project: string | null
}>()
const emit = defineEmits<{ open: [path: string], close: [] }>()
const omnod = useOmnod()
const title = ref<HTMLElement | null>(null)
/** The link-out row last tapped, which says why it does not open. */
const refused = ref<string | null>(null)

const join = (dir: string, name: string) => (dir ? `${dir}/${name}` : name)

/** Changed files, and every folder above one. */
const changed = computed(() => {
  const files = new Set<string>(), dirs = new Set<string>()
  for (const f of props.changes?.files ?? []) {
    files.add(f.path)
    const parts = f.path.split('/')
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'))
  }
  return { files, dirs }
})

type Row =
  | { k: 'entry', path: string, entry: TreeEntry, depth: number }
  | { k: 'note', path: string, text: string, depth: number }

/** The visible rows: each open folder's entries under it, indented. */
const rows = computed<Row[]>(() => {
  const out: Row[] = []
  const walk = (dir: string, depth: number) => {
    const l = props.tree[dir]
    if (!l) { if (dir) out.push({ k: 'note', path: `${dir}/…`, text: 'Loading…', depth }); return }
    if ('error' in l) { if (dir) out.push({ k: 'note', path: `${dir}/!`, text: l.error, depth }); return }
    if (dir && !l.entries.length) { out.push({ k: 'note', path: `${dir}/∅`, text: 'Empty folder', depth }); return }
    for (const e of l.entries) {
      const path = join(dir, e.name)
      out.push({ k: 'entry', path, entry: e, depth })
      if (e.kind === 'dir' && props.expanded[path]) walk(path, depth + 1)
    }
  }
  walk('', 0)
  return out
})

const root = computed(() => props.tree[''])

/** Lists the project and every open folder whose parents are open too (the visible ones) again. */
function refresh() {
  if (!props.project) return
  omnod.listDir('')
  for (const d of Object.keys(props.expanded)) {
    const parts = d.split('/')
    if (parts.every((_, i) => i === 0 || props.expanded[parts.slice(0, i).join('/')])) omnod.listDir(d)
  }
}
/** Which files are changed and how: counts and live dots flip every poll and do not move the tree. */
const changedKey = computed(() => (props.changes?.files ?? []).map(f => `${f.status}:${f.path}`).join('\0'))

function tap(r: Row & { k: 'entry' }) {
  refused.value = null
  if (r.entry.kind === 'dir') omnod.toggleDir(r.path)
  else if (r.entry.kind === 'link-out') refused.value = r.path
  else emit('open', r.path)
}

function words(r: Row & { k: 'entry' }) {
  const kind = r.entry.kind === 'dir' ? 'folder' : r.entry.kind === 'link-out' ? 'link outside the project' : 'file'
  const mark = r.entry.kind === 'dir' ? (changed.value.dirs.has(r.path) ? ', has changes' : '') : (changed.value.files.has(r.path) ? ', changed' : '')
  return `${r.entry.name}, ${kind}${mark}`
}

onMounted(() => {
  refresh()
  // Focus moves into the opened sheet.
  nextTick(() => title.value?.focus({ preventScroll: true }))
})
// The sheet only exists while open. A file added to or gone from the Changes list, and the end of
// the agent's turn (for files git ignores, or a project without git), list the tree again.
watch(changedKey, refresh)
watch(() => omnod.state.busy, (b, was) => { if (was && !b) refresh() })
</script>

<template>
  <div class="scrim" aria-hidden="true" @click="emit('close')" />
  <aside id="files-sheet" class="sheet left" role="dialog" aria-labelledby="files-title" @keydown.esc="emit('close')">
    <div class="sheet-head">
      <h1 id="files-title" ref="title" tabindex="-1">Files</h1>
      <button class="iconbtn" aria-label="Close Files" @click="emit('close')">✕</button>
    </div>
    <p v-if="!project" class="status-line wait">Pick a project first.</p>
    <p v-else-if="!root" class="status-line wait">Loading…</p>
    <p v-else-if="'error' in root" class="status-line wait">{{ root.error }}</p>
    <p v-else-if="!root.entries.length" class="status-line wait">This project is empty</p>
    <ul v-else class="plist ftree" aria-label="Project files">
      <li v-for="r in rows" :key="r.path" :style="{ '--depth': r.depth }">
        <p v-if="r.k === 'note'" class="status-line wait ftree-note">{{ r.text }}</p>
        <template v-else>
          <button
            :aria-label="words(r)"
            :aria-expanded="r.entry.kind === 'dir' ? (expanded[r.path] ? 'true' : 'false') : undefined"
            :class="{ out: r.entry.kind === 'link-out' }"
            @click="tap(r)"
          >
            <span class="ftree-icon" aria-hidden="true">{{ r.entry.kind === 'dir' ? (expanded[r.path] ? '▾' : '▸') : '' }}</span>
            <span class="ftree-name">{{ r.entry.name }}{{ r.entry.kind === 'dir' ? '/' : '' }}<span v-if="r.entry.kind === 'link-out'" aria-hidden="true"> ↗</span></span>
            <span v-if="r.entry.kind === 'dir' ? changed.dirs.has(r.path) : changed.files.has(r.path)" class="cdot" aria-hidden="true" />
          </button>
          <p v-if="refused === r.path" class="status-line bad ftree-note" role="alert">Outside the project</p>
        </template>
      </li>
    </ul>
  </aside>
</template>
