<script setup lang="ts">
// The Chat surface (EXPERIENCE.md option E, alpha scope): header, stream, cards, prompt bar, project picker.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { isDirty, sameMoment, type ChangeMoment } from '~/composables/useOmnod'
import { mapLine, normText } from '~/utils/editor'

type View = 'chat' | 'projects' | 'sessions' | 'settings'
type Go = View | 'changes' | 'files' | 'search'
type SheetK = 'changes' | 'files' | 'search'
const isSheet = (k: string | undefined): k is SheetK => k === 'changes' || k === 'files' || k === 'search'
type Overlay = 'projects' | 'sessions' | 'settings'
/**
 * The layers over chat, bottom first. Each has its own history entry, which carries the whole
 * stack, so Android back and ‹ step back through exactly what was shown. A full-screen overlay is
 * always alone; otherwise sheets (Changes, Files) and screens (a diff, the file view) stack: a
 * sheet opens over the screen under it, and a screen opened from a sheet has the sheet under it.
 * A diff with `moment` is a change card's then-diff (story 2.4); a file with `line` was opened from
 * a text search's hit (story 3.2) and shows that line marked.
 */
type Layer = { k: Overlay | SheetK } | { k: 'diff' | 'file', path: string, moment?: ChangeMoment, line?: number }

const omnod = useOmnod()
const s = omnod.state

const stack = ref<Layer[]>([])
const isOverlay = (l: Layer | undefined): l is { k: Overlay } => !!l && (l.k === 'projects' || l.k === 'sessions' || l.k === 'settings')
const overlay = computed<Overlay | null>(() => { const l = stack.value[0]; return isOverlay(l) ? l.k : null })
useKeepAwake()
useAppHeight()
useTextScale()
useFullscreen()
// At most one of the menu and the agent pop-over is open; opening one closes the other.
const layer = ref<null | 'menu' | 'agent'>(null)
const menuOpen = computed({
  get: () => layer.value === 'menu',
  set: (o: boolean) => { if (o) layer.value = 'menu'; else if (layer.value === 'menu') layer.value = null },
})
const agentOpen = computed({
  get: () => layer.value === 'agent',
  set: (o: boolean) => { if (o) layer.value = 'agent'; else if (layer.value === 'agent') layer.value = null },
})
const view = computed<View>(() => overlay.value ?? (s.project ? 'chat' : 'projects'))
/** The screen showing (a diff or the file view): the topmost one; sheets above it show over it. */
const screen = computed(() => {
  for (let i = stack.value.length - 1; i >= 0; i--) {
    const l = stack.value[i]!
    if (l.k === 'diff' || l.k === 'file') return { ...l, at: i }
  }
  return null
})
/** The sheet showing: the top layer, when it is one. */
const sheet = computed<SheetK | null>(() => { const t = stack.value.at(-1); return t && isSheet(t.k) ? t.k : null })
const menuView = computed<Go | 'file'>(() => {
  const t = stack.value.at(-1)
  if (!t || isOverlay(t)) return view.value
  return t.k === 'diff' ? 'changes' : t.k
})
/** The header's count; 'many' when git listed too many changes to show (the sheet says so). */
const changeCount = computed<number | 'many' | null>(() => s.changes?.repo ? (s.changes.tooMany ? 'many' : s.changes.files.length) : null)
const diffFile = computed(() => s.changes?.files.find(f => f.path === s.diffPath) ?? null)

const sameLayer = (a: Layer, b: Layer) => a.k === b.k && ('path' in a ? a.path : '') === ('path' in b ? b.path : '')
  && sameMoment('moment' in a ? a.moment : null, 'moment' in b ? b.moment : null)
  && ('line' in a ? a.line : undefined) === ('line' in b ? b.line : undefined)
const HEX = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/
/** A then-diff's moment from a history entry: kept only with good ids. */
function parseAt(v: unknown): ChangeMoment | undefined {
  if (!v || typeof v !== 'object') return undefined
  const { staged, working } = v as Record<string, unknown>
  const at: ChangeMoment = {}
  if (typeof staged === 'string' && HEX.test(staged)) at.staged = staged
  if (typeof working === 'string' && HEX.test(working)) at.working = working
  return at.staged || at.working ? at : undefined
}
// Plain data only (a JSON copy): history.pushState cannot clone Vue's reactive proxies.
const entry = (st: Layer[]) => ({ omnod: st.at(-1)?.k ?? 'chat', stack: JSON.parse(JSON.stringify(st)) as Layer[] })
/** A history entry's stack, checked: anything else counts as chat. */
function parseStack(v: unknown): Layer[] {
  if (!Array.isArray(v)) return []
  const out: Layer[] = []
  for (const l of v) {
    if (!l || typeof l !== 'object') return []
    const k = (l as any).k, path = (l as any).path
    if (k === 'diff' || k === 'file') {
      if (typeof path !== 'string') return []
      const moment = k === 'diff' ? parseAt((l as any).moment) : undefined
      const line = (l as any).line
      if (k === 'file' && Number.isInteger(line) && line > 0) out.push({ k, path, line })
      else out.push(moment ? { k, path, moment } : { k, path })
    }
    else if (['projects', 'sessions', 'settings', 'changes', 'files', 'search'].includes(k)) out.push({ k })
    else return []
  }
  return out
}

/** Shows a stack: the diff and the file view subscribe to their file only while they show. */
function apply(next: Layer[]) {
  stack.value = next
  const scr = screen.value
  if (scr?.k === 'diff') { if (s.diffPath !== scr.path || !sameMoment(s.diffAt, scr.moment ?? null)) omnod.openDiff(scr.path, scr.moment) } else omnod.closeDiff()
  if (scr?.k === 'file') omnod.showFile(scr.path)
  else omnod.hideFile()
}

/**
 * Moves to `next`: steps back to the part of the stack both share, then pushes the rest. Swapping
 * only the top layer replaces its entry, so back never returns to the old one.
 */
function navigate(next: Layer[]) {
  const cur = stack.value
  let k = 0
  while (k < cur.length && k < next.length && sameLayer(cur[k]!, next[k]!)) k++
  const pushFrom = (i: number) => {
    for (; i < next.length; i++) history.pushState(entry(next.slice(0, i + 1)), '')
    apply(next)
  }
  const pops = cur.length - k
  if (pops === 0) { if (next.length > k) pushFrom(k); return }
  if (pops === 1 && next.length > k) {
    history.replaceState(entry(next.slice(0, k + 1)), '')
    pushFrom(k + 1)
    return
  }
  if (next.length > k) {
    afterPop(() => pushFrom(k))
  }
  history.go(-pops)
}
const back = () => history.back()
/** What a sheet opens over: the screen at the top (sheets above it close), or chat. */
function sheetBase(): Layer[] {
  const st = [...stack.value]
  while (st.length && isSheet(st.at(-1)!.k)) st.pop()
  const t = st.at(-1)
  return t && (t.k === 'file' || t.k === 'diff') ? st : []
}
function openSheet(k: SheetK) {
  const st = stack.value
  const t = st.at(-1)
  if (t?.k === k) return
  // The list is the entry under its own screen: a diff over Changes, a file opened from Files.
  if (t && st.at(-2)?.k === k && t.k === (k === 'changes' ? 'diff' : 'file')) { history.back(); return }
  navigate([...sheetBase(), { k }])
}
/**
 * From the list or a change card: the diff opens with the Changes list under it for ‹ back. A
 * card's moment (`at`) opens the diff its counts describe (story 2.4).
 */
function openDiff(path: string, at?: ChangeMoment) {
  if (overlay.value) return
  const st = stack.value
  const t = st.at(-1)
  const base = t?.k === 'changes' ? st : t?.k === 'diff' ? st.slice(0, -1) : [...sheetBase(), { k: 'changes' } as Layer]
  // A plain copy: the card's `at` is a reactive proxy, which history.pushState cannot clone.
  const moment = at ? { ...(at.staged ? { staged: at.staged } : {}), ...(at.working ? { working: at.working } : {}) } : null
  navigate([...base, moment ? { k: 'diff', path, moment } : { k: 'diff', path }])
}
/** A then-diff's "Current diff": the live diff takes its place, with the nod bar. */
function openCurrentDiff() {
  if (s.diffPath) openDiff(s.diffPath)
}
/**
 * E03-REQ-02: from the Files sheet the file opens with the sheet under it for ‹ back. A text hit
 * from the Search sheet (E03-REQ-05) brings its `line`, shown marked, and opens over that sheet so
 * ‹ back returns to the results. A double tap on a diff's line does the same over the diff, so
 * ‹ back returns to the diff; the file opens read-only there, never in edit mode.
 */
function openFile(path: string, line?: number, from?: string) {
  if (overlay.value) return
  // A then-diff's line counts in that moment's text: it is found in today's file once it is in.
  jump.value = from !== undefined && line ? { path, line, from } : null
  const st = stack.value
  const top = st.at(-1)?.k
  const l: Layer = line && Number.isInteger(line) && line > 0 ? { k: 'file', path, line } : { k: 'file', path }
  if (top === 'diff' && s.drafts[path]?.editing) omnod.stopEdit(path)
  navigate(top === 'files' || top === 'search' || top === 'diff' ? [...st, l] : [l])
}
/** A then-diff's double-tapped line (`from`: the moment's text), and that line in today's file once mapped. */
const jump = ref<{ path: string, line: number, from: string, mapped?: number } | null>(null)
watch(() => [s.file, jump.value] as const, () => {
  const j = jump.value
  const f = s.file
  if (!j || j.mapped !== undefined || !f || f.path !== j.path || f.deleted) return
  j.mapped = f.text === null ? j.line : mapLine(normText(j.from), normText(f.text), j.line)
}, { deep: false })
/** The line the file view marks: a search hit's or live diff's as is; a then-diff's once mapped. */
const fileLine = computed(() => {
  const scr = screen.value
  if (scr?.k !== 'file' || scr.path !== s.filePath || !scr.line) return undefined
  const j = jump.value
  if (j && j.path === scr.path && j.line === scr.line) return j.mapped
  return scr.line
})
/** ☰ an open file, or another tab: the file view shows it in place of the one showing. */
function showFile(path: string) {
  const st = [...stack.value]
  while (st.length && isSheet(st.at(-1)!.k)) st.pop()
  const t = st.at(-1)
  if (isOverlay(t)) st.pop()
  navigate(t?.k === 'file' ? [...st.slice(0, -1), { k: 'file', path }] : [...st, { k: 'file', path }])
}
/** Open files with unsaved hand edits (story 3.3): their tabs are marked. */
const dirtyFiles = computed(() => Object.values(s.drafts).filter(isDirty).map(d => d.path))
/** A tab with unsaved edits closes on the second ✕ only, which discards them (never silently). */
let confirmClose: { path: string, at: number } | null = null
/** E03-REQ-03: closing the showing tab shows its neighbour; closing the last returns to chat. */
function closeFile(path: string) {
  if (isDirty(s.drafts[path])) {
    if (!confirmClose || confirmClose.path !== path || Date.now() - confirmClose.at > 8000) {
      confirmClose = { path, at: Date.now() }
      omnod.note(`Unsaved edits in ${path.split('/').pop()}. Tap ✕ again to discard them.`)
      return
    }
    confirmClose = null
  }
  omnod.discardDraft(path)
  const showing = s.filePath === path
  const next = omnod.closeFile(path)
  if (!showing) return
  if (next) showFile(next)
  else navigate([])
}
const waiting = computed(() => s.cards.length > 0)
const working = computed(() => s.busy && !waiting.value)

const blocked = computed(() => s.agent === 'not-found' || s.agent === 'signed-out')
const promptDisabled = computed(() => !s.connected || !s.project || blocked.value || s.ended || !!s.info?.starting)
const placeholder = computed(() => {
  if (!s.connected) return 'reconnecting…'
  if (s.agent === 'not-found') return 'Claude Code was not found'
  if (s.agent === 'signed-out') return 'Sign in with Claude Code itself'
  if (s.ended) return 'Session ended'
  if (s.info?.starting) return 'resuming…'
  return 'ask claude…'
})
const emptyText = computed(() => {
  if (s.agent === 'not-found') return 'Claude Code was not found.'
  if (s.agent === 'signed-out') return 'Sign in with Claude Code itself.'
  return `Ask Claude about ${s.project?.name ?? 'this project'}.`
})

function go(v: Go) {
  if (isSheet(v)) openSheet(v)
  else if (v === 'chat') navigate([])
  else navigate([{ k: v }])
}

/** Story 3.3: another project while hand edits are unsaved asks first; switching keeps them under their project. */
function leaveEdits(): boolean {
  const n = omnod.dirtyCount()
  return !n || window.confirm(`Unsaved edits in ${n} ${n === 1 ? 'file' : 'files'}. Switch anyway?`)
}
function pick(path: string) {
  if (path !== s.project?.path && !leaveEdits()) return
  omnod.clearNotice()
  omnod.open(path)
}

// A successful open replaces the project; leave the picker.
watch(() => s.project?.path, (p, old) => {
  if (p && p !== old && overlay.value === 'projects') history.back()
  // Another project: its changes and files are not the old one's.
  else if (p !== old && stack.value.length && !overlay.value) navigate([])
})

// Flow 3: a resumed or new session replaces the one showing; leave the list for the chat.
const switching = ref(false)
function resume(id: string) {
  omnod.clearNotice()
  switching.value = true
  omnod.resume(id)
}
function startNew() {
  omnod.clearNotice()
  switching.value = true
  omnod.newSession()
}
watch(() => s.helloCount, () => {
  if (switching.value && overlay.value === 'sessions') history.back()
  switching.value = false
})
watch(() => s.notice, (n) => { if (n) switching.value = false })
// Switching is refused while Claude works or waits (story 1's rule).
const locked = computed(() => s.busy || s.cards.length > 0)

// Android back closes the topmost layer first.
watch(layer, (now, was) => {
  if (now && !was) history.pushState({ ...entry(stack.value), omnod: now }, '')
  else if (now && was) history.replaceState({ ...entry(stack.value), omnod: now }, '')
  else if (!now && was && history.state?.omnod === was) history.back()
})
/**
 * Nuxt's router answers every popstate by writing `{}` over the entry it lands on, some time later
 * (after its middleware). So the stack is read first (onPop listens in the capture phase, before
 * the router), stamped back on the entry once the router reports done, and any history step that
 * follows a pop waits for that too: otherwise the router would wipe the new entry instead.
 */
let popping = false
let popTimer: ReturnType<typeof setTimeout> | null = null
let afterPops: (() => void)[] = []
/** Runs `then` once the coming pop (history.back or go) has settled. */
function afterPop(then: () => void) { afterPops.push(then) }
function popSettled() {
  if (!popping) return
  popping = false
  if (popTimer) { clearTimeout(popTimer); popTimer = null }
  history.replaceState(layer.value ? { ...entry(stack.value), omnod: layer.value } : entry(stack.value), '')
  const run = afterPops
  afterPops = []
  for (const f of run) f()
}
useRouter().afterEach(() => { popSettled() })
function onPop() {
  if (layer.value) layer.value = null
  else apply(parseStack(history.state?.stack))
  popping = true
  // Should the router never report, go on without it.
  if (popTimer) clearTimeout(popTimer)
  popTimer = setTimeout(popSettled, 1500)
}

// Recolour without a reload on `theme` messages, focus and reconnects.
// Only the newest link survives: a pending one is dropped when a newer tick supersedes it.
let pendingTheme: HTMLLinkElement | null = null
watch(() => s.themeTick, () => {
  pendingTheme?.remove()
  const next = document.createElement('link')
  next.rel = 'stylesheet'
  next.dataset.theme = ''
  next.href = `/theme.css?t=${Date.now()}`
  pendingTheme = next
  next.onload = () => {
    if (pendingTheme !== next) return
    pendingTheme = null
    document.querySelectorAll('link#theme, link[data-theme]').forEach((l) => { if (l !== next) l.remove() })
    next.id = 'theme'
  }
  next.onerror = () => { if (pendingTheme === next) pendingTheme = null; next.remove() }
  document.head.append(next)
})

function closeMenuOnOutside(e: PointerEvent) {
  const t = e.target as HTMLElement
  if (menuOpen.value && !t.closest('.menu') && !t.closest('[aria-controls="app-menu"]')) menuOpen.value = false
  if (agentOpen.value && !t.closest('.agent-pop') && !t.closest('[aria-controls="agent-pop"]')) agentOpen.value = false
}

// Sheets and the diff start under the header, however tall it is (large fonts, the connection bar).
const shell = ref<HTMLElement | null>(null)
let headRo: ResizeObserver | null = null
function measureHead() {
  const h = shell.value?.querySelector<HTMLElement>(':scope > .header')
  if (h && shell.value) shell.value.style.setProperty('--top-h', `${h.offsetTop + h.offsetHeight}px`)
}
watch(() => s.connected, () => nextTick(measureHead))

onMounted(() => {
  const h = shell.value?.querySelector<HTMLElement>(':scope > .header')
  if (h) { headRo = new ResizeObserver(measureHead); headRo.observe(h) }
  measureHead()
  window.addEventListener('popstate', onPop, true)
  document.addEventListener('pointerdown', closeMenuOnOutside)
})
onBeforeUnmount(() => {
  headRo?.disconnect()
  window.removeEventListener('popstate', onPop, true)
  document.removeEventListener('pointerdown', closeMenuOnOutside)
})

function onGo(v: Go | (() => void)) {
  const run = () => (typeof v === 'function' ? v() : go(v))
  if (history.state?.omnod === 'menu') {
    // The menu's history entry is dropped when it closes; navigate after that.
    afterPop(run)
  } else {
    run()
  }
}
</script>

<template>
  <div ref="shell" class="shell">
    <ConnectionBar v-if="!s.connected && s.everConnected" />
    <AppHeader
      v-model:menu-open="menuOpen"
      v-model:agent-open="agentOpen"
      :project="s.project?.name ?? null"
      :working="working"
      :waiting="waiting"
      :changes="changeCount"
      :view="menuView"
      :files="s.openFiles"
      :file="screen?.k === 'file' && stack.at(-1)?.k === 'file' ? s.filePath : null"
      @go="onGo"
      @file="p => onGo(() => showFile(p))"
    />
    <AgentPopover
      v-if="agentOpen"
      :info="s.info"
      :working="working"
      :waiting="waiting"
      :busy="s.busy"
      :ended="s.ended"
      :connected="s.connected"
      :notice="s.notice"
      @mode="m => { omnod.clearNotice(); omnod.setMode(m) }"
      @model="m => { omnod.clearNotice(); omnod.setModel(m) }"
      @allow-all="on => omnod.setAllowAll(on)"
      @stop="omnod.stop()"
      @close="agentOpen = false"
    />
    <ProjectPicker
      v-if="view === 'projects'"
      :agent="s.agent"
      :current="s.project?.path ?? null"
      :notice="s.notice"
      :connected="s.connected"
      :create-error="s.createError?.text ?? ''"
      @pick="pick"
      @recheck="omnod.recheck()"
      @create="name => { if (!leaveEdits()) return; omnod.clearNotice(); omnod.createProject(name) }"
      @edit-name="omnod.clearCreateError()"
    />
    <SessionList
      v-else-if="view === 'sessions'"
      :sessions="s.sessions"
      :current="s.sessionId"
      :project="s.project?.name ?? null"
      :locked="locked"
      :connected="s.connected"
      :notice="s.notice"
      @resume="resume"
      @new="startNew"
    />
    <SettingsScreen v-else-if="view === 'settings'" />
    <template v-else>
      <ChatStream
        :items="s.items"
        :cards="s.cards"
        :ended="s.ended"
        :empty="blocked ? '' : emptyText"
        :epoch="s.helloCount"
        :connected="s.connected"
        @allow="omnod.allow"
        @deny="omnod.deny"
        @answer="omnod.answer"
        @restart="omnod.restart()"
        @diff="openDiff"
      >
        <template #empty>
          <SessionList
            v-if="!blocked && s.sessions.some(e => e.id !== s.sessionId)"
            inline
            :sessions="s.sessions"
            :current="s.sessionId"
            :project="s.project?.name ?? null"
            :locked="locked"
            :connected="s.connected"
            @resume="resume"
            @new="startNew"
          />
        </template>
      </ChatStream>
      <p v-if="blocked" class="notice inline-notice blocked" role="status">
        <span>{{ emptyText }}</span>
        <button class="btn" :disabled="!s.connected" @click="omnod.recheck()">Check again</button>
      </p>
      <p v-if="s.notice" class="notice inline-notice" role="alert">{{ s.notice }}</p>
      <PromptBar
        :disabled="promptDisabled"
        :placeholder="placeholder"
        :busy="s.busy"
        :commands="s.info?.commands ?? []"
        :project="s.project?.path ?? null"
        :restore="s.restore"
        @send="(t, files) => { omnod.clearNotice(); omnod.prompt(t, files) }"
        @stop="omnod.stop()"
      />
    </template>
    <LazyDiffView
      v-if="screen?.k === 'diff' && s.diffPath"
      :path="s.diffPath"
      :diff="s.diff"
      :file="diffFile"
      :then="!!s.diffAt"
      :at="s.diffAt"
      @back="back"
      @current="openCurrentDiff"
      @open="openFile"
    />
    <LazyFileView
      v-else-if="screen?.k === 'file' && s.filePath"
      :path="s.filePath"
      :file="s.file"
      :line="fileLine"
      :files="s.openFiles"
      :draft="s.drafts[s.filePath] ?? null"
      :dirty="dirtyFiles"
      @back="back"
      @select="showFile"
      @close="closeFile"
      @edit="omnod.startEdit"
      @text="omnod.setDraftText"
      @stop-edit="omnod.stopEdit"
      @save="omnod.save"
      @discard="omnod.discardDraft"
      @keep-mine="omnod.keepMine"
      @take-theirs="omnod.takeTheirs"
      @back-to-editing="omnod.backToEditing"
    />
    <!-- Sheets open over the screen under them (EXPERIENCE.md, Stacking). -->
    <ChangesSheet
      v-if="sheet === 'changes'"
      :changes="s.changes"
      :project="s.project?.name ?? null"
      @open="openDiff"
      @close="back"
    />
    <FilesSheet
      v-else-if="sheet === 'files'"
      :tree="s.tree"
      :expanded="s.expanded"
      :changes="s.changes"
      :project="s.project?.path ?? null"
      :find="s.find"
      @open="p => openFile(p)"
      @close="back"
    />
    <SearchSheet
      v-else-if="sheet === 'search'"
      :find="s.find"
      :project="s.project?.path ?? null"
      @open="openFile"
      @close="back"
    />
    <!-- Q1a: after a reject, Undo for about 8 s; a refused nod or undo says why. Never a pop-up. -->
    <div v-if="s.undo || s.nodNote" class="nod-toast">
      <p v-if="s.nodNote" class="nod-note">{{ s.nodNote.text }}</p>
      <div v-if="s.undo" class="nod-undo">
        <span class="nod-what">Rejected {{ s.undo.what }}</span>
        <button class="btn primary" :disabled="!s.connected" @click="omnod.undo()">Undo</button>
      </div>
    </div>
    <div class="sr-only" aria-live="polite" role="status">{{ s.announce }}</div>
  </div>
</template>

<style scoped>
.inline-notice { margin: 0; padding: var(--s1) var(--s3); }
.blocked { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; }
.blocked .btn { flex: 0 1 auto; }
</style>
