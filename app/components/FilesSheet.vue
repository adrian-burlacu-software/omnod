<script setup lang="ts">
// The Files sheet (E03-REQ-01), from the left: the project tree, one folder listed when it is
// opened. Folders first, then files, by name (the server sorts, as the Changes list does). Changed
// files carry a live dot from the Changes list itself, so the two always agree (INV-7); a folder
// with changes inside carries one too. A link out of the project shows ↗ and is not opened.
// The name box on top (story 3.2, E03-REQ-04): files filter as the user types, by their own name
// only, with its own `.*` Pattern and `Aa` Match case toggles; while it has text the matching files
// replace the tree, the match marked. The text search has its own sheet (SearchSheet.vue).
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useOmnod, type Changes, type Find, type Listing, type TreeEntry } from '~/composables/useOmnod'
import { baseName, dirName } from '~/utils/changes'
import { markParts, matchFiles } from '~/utils/find'
import { usePinch } from '~/composables/usePinch'

const props = defineProps<{
  tree: Readonly<Record<string, Listing>>
  expanded: Readonly<Record<string, true>>
  changes: Changes | null
  project: string | null
  find: Readonly<Find>
}>()
const emit = defineEmits<{ open: [path: string], close: [] }>()
const omnod = useOmnod()
const title = ref<HTMLElement | null>(null)
const sheet = ref<HTMLElement | null>(null)
// Pinch the list's text to size it (Files, Search, Changes, Sessions and Projects share the size).
usePinch(sheet, 'lists', { anchor: 'li, p' })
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

/** The name box has text: matching files show in place of the tree. */
const finding = computed(() => !!props.find.nameQuery.trim())
const nameOpts = computed(() => ({ regex: props.find.nameRegex, matchCase: props.find.nameMatchCase }))
const nameMatch = computed(() => (finding.value && props.find.files?.project === props.project ? matchFiles(props.find.files.list, props.find.nameQuery, nameOpts.value) : { files: [] as string[], more: false }))
const nameHits = computed(() => ('files' in nameMatch.value ? nameMatch.value.files : []))
const invalid = computed(() => 'invalid' in nameMatch.value)
const more = computed(() => 'more' in nameMatch.value && nameMatch.value.more)
/** The marked parts of a file's name. */
const nameParts = (p: string) => markParts(baseName(p), props.find.nameRegex ? props.find.nameQuery : props.find.nameQuery.trim(), nameOpts.value)

function onInput(e: Event) {
  omnod.setNameQuery((e.target as HTMLInputElement).value)
  if (finding.value) void omnod.loadFindFiles()
}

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
  if (finding.value) void omnod.loadFindFiles()
  // Focus moves into the opened sheet.
  nextTick(() => title.value?.focus({ preventScroll: true }))
})
// The sheet only exists while open. A file added to or gone from the Changes list, and the end of
// the agent's turn (for files git ignores, or a project without git), list the tree again.
watch(changedKey, refresh)
watch(() => omnod.state.busy, (b, was) => { if (was && !b) { refresh(); if (finding.value) void omnod.loadFindFiles(true) } })
</script>

<template>
  <div class="scrim" aria-hidden="true" @click="emit('close')" />
  <aside id="files-sheet" ref="sheet" class="sheet left list-zoom" role="dialog" aria-labelledby="files-title" @keydown.esc="emit('close')">
    <div class="sheet-head">
      <h1 id="files-title" ref="title" tabindex="-1">Files</h1>
      <button class="iconbtn" aria-label="Close Files" @click="emit('close')">✕</button>
    </div>
    <div v-if="project" class="find-row" role="search">
      <input
        class="field find-field"
        type="search"
        autocomplete="off"
        autocapitalize="off"
        spellcheck="false"
        aria-label="Find files by name"
        placeholder="Find files by name"
        :value="find.nameQuery"
        @input="onInput"
        @keydown.enter.prevent
      >
      <button v-if="find.nameQuery" class="iconbtn" aria-label="Clear name" @click="omnod.setNameQuery('')">✕</button>
    </div>
    <div v-if="project" class="find-opts" role="group" aria-label="Name options">
      <button class="find-opt" :aria-pressed="find.nameRegex ? 'true' : 'false'" aria-label="Pattern" title="Pattern" @click="omnod.setFindOption('nameRegex', !find.nameRegex)">.*</button>
      <button class="find-opt" :aria-pressed="find.nameMatchCase ? 'true' : 'false'" aria-label="Match case" title="Match case" @click="omnod.setFindOption('nameMatchCase', !find.nameMatchCase)">Aa</button>
    </div>
    <template v-if="project && finding">
      <p v-if="!find.files && find.filesState === 'failed'" class="status-line bad">The file list could not be loaded.</p>
      <p v-else-if="!find.files || find.files.project !== project" class="status-line wait">Loading files…</p>
      <p v-else-if="invalid" class="status-line bad" role="alert">Not a valid pattern</p>
      <template v-else>
        <p v-if="find.files.truncated" class="status-line wait">Only the first {{ find.files.list.length.toLocaleString('en') }} files are searched</p>
        <p v-if="!nameHits.length" class="status-line wait">No files match</p>
        <p v-else-if="more" class="status-line wait">Showing the first {{ nameHits.length }}</p>
      </template>
      <ul v-if="find.files && find.files.project === project && !invalid && nameHits.length" class="plist find-list" aria-label="Matching files">
        <li v-for="p in nameHits" :key="p">
          <button :aria-label="`${p}, file`" @click="emit('open', p)">
            <span class="cname find-text-name"><template v-for="(part, i) in nameParts(p)" :key="i"><mark v-if="part.hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></span>
            <span v-if="dirName(p)" class="cdir">{{ dirName(p) }}</span>
          </button>
        </li>
      </ul>
    </template>
    <p v-else-if="!project" class="status-line wait">Pick a project first.</p>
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
