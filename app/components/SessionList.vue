<script setup lang="ts">
// Flow 3: the project's earlier sessions, newest first, with "New session" at the top.
// Full screen under ☰ Sessions; `inline` is the short form an empty chat shows.
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { SessionEntry } from '~/composables/useOmnod'
import { relTime } from '~/utils/relTime'
import { usePinch } from '~/composables/usePinch'

const props = defineProps<{
  sessions: readonly SessionEntry[]
  current: string | null
  project: string | null
  /** Claude is working or waiting: switching is refused (story 1's rule) */
  locked: boolean
  connected: boolean
  notice?: string
  inline?: boolean
}>()
const emit = defineEmits<{ resume: [id: string], new: [] }>()

// Relative times stay fresh while the list is open.
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | null = null
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 30000) })
onBeforeUnmount(() => { if (timer) clearInterval(timer) })

const rows = computed(() => props.inline ? props.sessions.filter(e => e.id !== props.current) : props.sessions)
const disabled = computed(() => !props.connected || props.locked)
// Pinch the list's text to size it (lists share the size). The inline form lives in the chat, which zooms it.
const root = ref<HTMLElement | null>(null)
usePinch(() => (props.inline ? null : root.value), 'lists', { anchor: 'li, p' })
</script>

<template>
  <section ref="root" :class="inline ? 'sessions-inline' : 'picker list-zoom'" :aria-labelledby="inline ? 'sessions-inline-title' : 'sessions-title'">
    <h1 v-if="!inline" id="sessions-title">Sessions</h1>
    <h2 v-else id="sessions-inline-title" class="sessions-sub">Earlier sessions</h2>
    <p v-if="!inline && project" class="root">{{ project }}</p>
    <p v-if="!inline && notice" class="notice" role="alert">{{ notice }}</p>
    <p v-if="locked" class="status-line wait">Claude is working. Answer it or wait, then switch.</p>
    <button v-if="!inline" class="btn primary new-session" :disabled="disabled || !project" @click="emit('new')">New session</button>
    <p v-if="!inline && !project" class="status-line wait">Pick a project first.</p>
    <p v-else-if="!inline && !rows.length" class="status-line wait">No sessions yet in this project.</p>
    <ul v-if="rows.length" class="plist slist" role="list" aria-label="Sessions">
      <li v-for="e in rows" :key="e.id" role="listitem">
        <button
          :aria-current="e.id === current ? 'true' : undefined"
          :aria-disabled="e.gone || disabled || e.id === current ? 'true' : undefined"
          :class="{ gone: e.gone }"
          @click="!e.gone && !disabled && e.id !== current && emit('resume', e.id)"
        >
          <span class="slabel">{{ e.label || 'Untitled session' }}</span>
          <span class="smeta">
            <template v-if="e.gone">This session can't be resumed</template>
            <template v-else>{{ relTime(e.lastActive, now) }}<template v-if="e.id === current"> · showing</template></template>
          </span>
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.new-session { flex: 0 0 auto; }
.sessions-inline { display: flex; flex-direction: column; gap: var(--s2); margin-top: var(--s3); }
.sessions-sub { font: 0.8125em/1.3 var(--font-mono); color: var(--ink-secondary); margin: 0; }
.slist button { display: flex; flex-direction: column; gap: 2px; }
.slabel { overflow-wrap: anywhere; }
.smeta { font: 0.75em/1.3 var(--font-mono); color: var(--ink-secondary); }
.slist button[aria-disabled="true"] { cursor: default; }
.slist button.gone .slabel { color: var(--ink-secondary); }
</style>
