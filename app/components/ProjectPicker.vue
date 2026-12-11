<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import type { AgentState } from '~/composables/useOmnod'

const props = defineProps<{ agent: AgentState, current: string | null, notice: string, connected: boolean }>()
const emit = defineEmits<{ pick: [path: string], recheck: [] }>()

const root = ref('')
const projects = ref<{ name: string, path: string }[]>([])
const loading = ref(true)
const failed = ref(false)

async function load() {
  loading.value = true
  failed.value = false
  try {
    const r = await fetch('/api/projects', { cache: 'no-store' })
    if (!r.ok) throw new Error(String(r.status))
    const data = await r.json()
    root.value = data.root
    projects.value = data.projects
  } catch {
    failed.value = true
  } finally {
    loading.value = false
  }
}
onMounted(load)

const status = computed(() => {
  switch (props.agent) {
    case 'ready': return { cls: 'ok', text: 'Claude Code ready' }
    case 'not-found': return { cls: 'bad', text: 'Claude Code was not found' }
    case 'signed-out': return { cls: 'bad', text: 'Sign in with Claude Code itself' }
    case 'unknown': return { cls: 'wait', text: 'Claude Code found' }
    default: return { cls: 'wait', text: props.connected ? 'Checking Claude Code…' : 'Connecting…' }
  }
})
</script>

<template>
  <section class="picker" aria-labelledby="picker-title">
    <h1 id="picker-title">Pick a project</h1>
    <p class="status-line" :class="status.cls" role="status">{{ status.text }}</p>
    <div v-if="agent === 'not-found' || agent === 'signed-out'" class="row">
      <button class="btn" @click="emit('recheck')">Check again</button>
    </div>
    <p v-if="notice" class="notice" role="alert">{{ notice }}</p>
    <p v-if="root" class="root">{{ root }}</p>
    <p v-if="loading" class="status-line wait">Loading folders…</p>
    <p v-else-if="failed" class="notice">The folder list could not be loaded. <button class="btn" @click="load">Try again</button></p>
    <p v-else-if="!projects.length" class="status-line wait">No folders here.</p>
    <ul v-else class="plist" aria-label="Projects">
      <li v-for="p in projects" :key="p.path">
        <button :aria-current="p.path === current ? 'true' : undefined" @click="emit('pick', p.path)">
          {{ p.name }}
        </button>
      </li>
    </ul>
  </section>
</template>
