<script setup lang="ts">
// The agent quick view: state in words, mode, model, allow all and Stop (E01-REQ-08/12/13/14/16).
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { SessionInfo } from '~/composables/useOmnod'

const props = defineProps<{
  info: SessionInfo | null
  working: boolean
  waiting: boolean
  busy: boolean
  ended: boolean
  connected: boolean
  /** the latest plain note; a refusal arrives as one */
  notice: string
}>()
const emit = defineEmits<{ mode: [mode: string], model: [model: string], allowAll: [on: boolean], stop: [], close: [] }>()

/** Offered modes and their labels. Never bypassPermissions or dontAsk. */
const MODES: { value: string, label: string }[] = [
  { value: 'auto', label: 'auto' },
  { value: 'default', label: 'ask' },
  { value: 'acceptEdits', label: 'accept edits' },
  { value: 'plan', label: 'plan' },
]

const root = ref<HTMLElement | null>(null)
const live = computed(() => props.connected && !!props.info && !props.ended)
const stateWord = computed(() => {
  if (!props.connected) return 'Not connected'
  if (props.ended) return 'Session ended'
  if (!props.info) return 'No session'
  if (props.waiting) return 'Waiting for you'
  if (props.working) return 'Working'
  return 'Idle'
})
/** A mode the CLI reports that Omnod does not offer is shown, but cannot be picked. */
const foreignMode = computed(() => props.info && !MODES.some(m => m.value === props.info!.mode) ? props.info.mode : null)
const pendingMode = ref<string | null>(null)
const pendingModel = ref<string | null>(null)
watch(() => props.info?.mode, () => { pendingMode.value = null })
watch(() => props.info?.model, () => { pendingModel.value = null })
// A refusal arrives as a note; the select already shows the old value, so only the hint goes.
watch(() => props.notice, (n) => { if (n) { pendingMode.value = null; pendingModel.value = null } })

function onMode(e: Event) {
  const el = e.target as HTMLSelectElement
  const v = el.value
  // The select keeps showing the confirmed mode until the CLI agrees (E01-REQ-12).
  el.value = props.info?.mode ?? ''
  if (v && v !== props.info?.mode) { pendingMode.value = v; emit('mode', v) }
}
function onModel(e: Event) {
  const el = e.target as HTMLSelectElement
  const v = el.value
  el.value = props.info?.model ?? ''
  if (v && v !== props.info?.model) { pendingModel.value = v; emit('model', v) }
}
const modeLabel = (v: string) => MODES.find(m => m.value === v)?.label ?? v
const modelLabel = (v: string) => props.info?.models.find(m => m.value === v)?.displayName ?? v

function onKey(e: KeyboardEvent) {
  if (e.key === 'Escape') { e.preventDefault(); emit('close') }
}

onMounted(async () => {
  await nextTick()
  root.value?.querySelector<HTMLElement>('select:not(:disabled), button:not(:disabled), [tabindex="-1"]')?.focus()
})
</script>

<template>
  <section
    id="agent-pop"
    ref="root"
    class="agent-pop"
    role="dialog"
    aria-labelledby="agent-pop-title"
    @keydown="onKey"
  >
    <h2 id="agent-pop-title" class="pop-title" tabindex="-1">
      Claude <span class="pop-state">{{ stateWord }}</span>
    </h2>

    <div class="pop-row pop-select">
      <label for="agent-mode">Mode</label>
      <select id="agent-mode" class="field" :value="info?.mode ?? ''" :disabled="!live" @change="onMode">
        <option v-if="foreignMode" :value="foreignMode" disabled>{{ foreignMode }}</option>
        <option v-for="m in MODES" :key="m.value" :value="m.value">{{ m.label }}</option>
      </select>
      <p v-if="pendingMode" class="pop-hint" role="status">switching to {{ modeLabel(pendingMode) }}…</p>
    </div>

    <div class="pop-row pop-select">
      <label for="agent-model">Model</label>
      <select id="agent-model" class="field" :value="info?.model ?? ''" :disabled="!live || !info?.models.length" @change="onModel">
        <option v-if="!info?.model" value="" disabled>{{ info?.activeModel ? `as started (${info.activeModel})` : 'as started' }}</option>
        <option v-for="m in info?.models ?? []" :key="m.value" :value="m.value">{{ m.displayName }}</option>
      </select>
      <p v-if="pendingModel" class="pop-hint" role="status">switching to {{ modelLabel(pendingModel) }}…</p>
    </div>

    <div class="pop-row pop-switch">
      <span id="allow-all-label">Allow all</span>
      <button
        class="switch"
        role="switch"
        :aria-checked="info?.allowAll ? 'true' : 'false'"
        aria-labelledby="allow-all-label"
        aria-describedby="allow-all-hint"
        :disabled="!live"
        @click="emit('allowAll', !info?.allowAll)"
      >
        <span class="knob" aria-hidden="true" />
        <span class="switch-word" aria-hidden="true">{{ info?.allowAll ? 'on' : 'off' }}</span>
      </button>
      <p id="allow-all-hint" class="pop-hint">Tool requests are allowed without asking. Questions still ask you.</p>
    </div>

    <button class="btn deny pop-stop" :disabled="!live || !busy" @click="emit('stop')">Stop</button>
  </section>
</template>
