<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { AgentState } from '~/composables/useOmnod'
import { usePinch } from '~/composables/usePinch'

const props = defineProps<{ agent: AgentState, current: string | null, notice: string, connected: boolean, createError: string }>()
const emit = defineEmits<{ pick: [path: string], recheck: [], create: [name: string], editName: [] }>()
// Pinch the list's text to size it (Files, Search, Changes, Sessions and Projects share the size).
const pickerEl = ref<HTMLElement | null>(null)
usePinch(pickerEl, 'lists', { anchor: 'li, p' })

// E02-REQ-11: New project. The server checks the name; its refusal shows under the field.
const newName = ref('')
const creating = ref(false)
watch(() => props.createError, () => { creating.value = false })
watch(() => props.connected, (c) => { if (!c) creating.value = false })
function create() {
  const name = newName.value.trim()
  if (!name || creating.value || !props.connected) return
  creating.value = true
  emit('create', name)
}
function onInput() {
  if (props.createError) emit('editName')
}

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
  <section ref="pickerEl" class="picker list-zoom" aria-labelledby="picker-title">
    <h1 id="picker-title">Pick a project</h1>
    <p class="status-line" :class="status.cls" role="status">{{ status.text }}</p>
    <div v-if="agent === 'not-found' || agent === 'signed-out'" class="row">
      <button class="btn" @click="emit('recheck')">Check again</button>
    </div>
    <p v-if="notice" class="notice" role="alert">{{ notice }}</p>
    <p v-if="root" class="root">{{ root }}</p>
    <form class="new-project" aria-label="New project" @submit.prevent="create">
      <label for="new-project-name" class="new-label">New project</label>
      <div class="new-row">
        <input
          id="new-project-name"
          v-model="newName"
          class="field"
          type="text"
          name="name"
          maxlength="64"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          enterkeyhint="go"
          placeholder="name"
          :aria-invalid="createError ? 'true' : undefined"
          :aria-describedby="createError ? 'new-project-error' : undefined"
          @input="onInput"
        >
        <button class="btn primary" type="submit" :disabled="!connected || creating || !newName.trim()">Create</button>
      </div>
      <p v-if="createError" id="new-project-error" class="notice new-error" role="alert">{{ createError }}</p>
    </form>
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
