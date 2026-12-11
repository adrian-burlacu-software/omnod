<script setup lang="ts">
// The Chat surface (EXPERIENCE.md option E, alpha scope): header, stream, cards, prompt bar, project picker.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

type View = 'chat' | 'projects' | 'sessions' | 'settings'
type Go = View | 'changes'

const omnod = useOmnod()
const s = omnod.state

const overlay = ref<null | 'projects' | 'sessions' | 'settings'>(null)
useKeepAwake()
useAppHeight()
useChatScale()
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
// The Changes sheet over chat, and above it a file's diff at full width (Q1b). Each has a history
// entry, so Android back and ‹ step from the diff to the list to chat.
const sheet = ref(false)
const menuView = computed<Go>(() => (!overlay.value && (sheet.value || s.diffPath) ? 'changes' : view.value))
const changeCount = computed(() => s.changes?.repo ? s.changes.files.length : null)
const diffFile = computed(() => s.changes?.files.find(f => f.path === s.diffPath) ?? null)
/** History entries above chat: a full-screen view, or the sheet and maybe its diff. */
const depth = () => (overlay.value ? 1 : 0) + (sheet.value ? 1 : 0) + (s.diffPath ? 1 : 0)
/** Steps back to chat, then runs `then`. */
function unwind(then?: () => void) {
  const n = depth()
  if (!n) { then?.(); return }
  if (then) {
    const after = () => { window.removeEventListener('popstate', after); then() }
    window.addEventListener('popstate', after)
  }
  history.go(-n)
}
const back = () => history.back()
function openChanges() {
  if (s.diffPath) { history.back(); return } // the list is the entry under the diff
  if (overlay.value) {
    history.replaceState({ omnod: 'changes' }, '')
    overlay.value = null
  } else if (!sheet.value) {
    history.pushState({ omnod: 'changes' }, '')
  }
  sheet.value = true
}
/** From the list or a change card: the diff opens over chat, with the list under it for ‹ back. */
function openDiff(path: string) {
  if (overlay.value) return
  if (!sheet.value) history.pushState({ omnod: 'changes' }, '')
  sheet.value = true
  if (s.diffPath) history.replaceState({ omnod: 'diff', path }, '')
  else history.pushState({ omnod: 'diff', path }, '')
  omnod.openDiff(path)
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
  if (v === 'changes') openChanges()
  else if (v === 'chat') unwind()
  else if (sheet.value || s.diffPath) unwind(() => go(v))
  else if (overlay.value !== v) {
    if (overlay.value) history.replaceState({ omnod: v }, '')
    else history.pushState({ omnod: v }, '')
    overlay.value = v
  }
}

function pick(path: string) {
  omnod.clearNotice()
  omnod.open(path)
}

// A successful open replaces the project; leave the picker.
watch(() => s.project?.path, (p, old) => {
  if (p && p !== old && overlay.value === 'projects') history.back()
  // Another project: its changes are not the old one's.
  else if (p !== old && (sheet.value || s.diffPath)) unwind()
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
  if (now && !was) history.pushState({ omnod: now }, '')
  else if (now && was) history.replaceState({ omnod: now }, '')
  else if (!now && was && history.state?.omnod === was) history.back()
})
function onPop() {
  if (layer.value) { layer.value = null; return }
  const st = history.state?.omnod
  if (st === 'diff' && typeof history.state.path === 'string') {
    sheet.value = true
    if (s.diffPath !== history.state.path) omnod.openDiff(history.state.path)
  } else {
    omnod.closeDiff()
    sheet.value = st === 'changes'
  }
  if (overlay.value && st !== overlay.value) overlay.value = null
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
  window.addEventListener('popstate', onPop)
  document.addEventListener('pointerdown', closeMenuOnOutside)
})
onBeforeUnmount(() => {
  headRo?.disconnect()
  window.removeEventListener('popstate', onPop)
  document.removeEventListener('pointerdown', closeMenuOnOutside)
})

function onGo(v: Go) {
  if (history.state?.omnod === 'menu') {
    // The menu's history entry is dropped when it closes; navigate after that.
    const after = () => { window.removeEventListener('popstate', after); go(v) }
    window.addEventListener('popstate', after)
  } else {
    go(v)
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
      @go="onGo"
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
      @create="name => { omnod.clearNotice(); omnod.createProject(name) }"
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
      v-if="s.diffPath && !overlay"
      :path="s.diffPath"
      :diff="s.diff"
      :file="diffFile"
      @back="back"
    />
    <ChangesSheet
      v-else-if="sheet && !overlay"
      :changes="s.changes"
      :project="s.project?.name ?? null"
      @open="openDiff"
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
