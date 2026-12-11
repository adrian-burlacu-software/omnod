<script setup lang="ts">
// The Chat surface (EXPERIENCE.md option E, alpha scope): header, stream, cards, prompt bar, project picker.
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'

type View = 'chat' | 'projects' | 'sessions' | 'settings'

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

function go(v: View) {
  if (v === 'chat') {
    if (overlay.value) history.back()
  } else if (overlay.value !== v) {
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
  if (overlay.value && history.state?.omnod !== overlay.value) overlay.value = null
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

onMounted(() => {
  window.addEventListener('popstate', onPop)
  document.addEventListener('pointerdown', closeMenuOnOutside)
})
onBeforeUnmount(() => {
  window.removeEventListener('popstate', onPop)
  document.removeEventListener('pointerdown', closeMenuOnOutside)
})

function onGo(v: View) {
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
  <div class="shell">
    <ConnectionBar v-if="!s.connected && s.everConnected" />
    <AppHeader
      v-model:menu-open="menuOpen"
      v-model:agent-open="agentOpen"
      :project="s.project?.name ?? null"
      :working="working"
      :waiting="waiting"
      :view="view"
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
      @pick="pick"
      @recheck="omnod.recheck()"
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
    <div class="sr-only" aria-live="polite" role="status">{{ s.announce }}</div>
  </div>
</template>

<style scoped>
.inline-notice { margin: 0; padding: var(--s1) var(--s3); }
.blocked { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; }
.blocked .btn { flex: 0 1 auto; }
</style>
