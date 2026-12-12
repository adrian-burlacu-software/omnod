<script setup lang="ts">
import { computed, ref, watch } from 'vue'

type Go = 'chat' | 'projects' | 'sessions' | 'settings' | 'changes' | 'files' | 'search'
const props = defineProps<{
  project: string | null, working: boolean, waiting: boolean, changes: number | 'many' | null, view: Go | 'file'
  /** the file view's open files, and the one showing */
  files: readonly string[], file: string | null
}>()
const emit = defineEmits<{ go: [view: Go], file: [path: string] }>()
const menuOpen = defineModel<boolean>('menuOpen', { default: false })
const agentOpen = defineModel<boolean>('agentOpen', { default: false })
const agentBtn = ref<HTMLButtonElement | null>(null)

// E01-REQ-16: the name says what the agent is doing; "waiting for you" while a card is pending.
const label = computed(() => `Claude: ${props.waiting ? 'waiting for you' : props.working ? 'working' : 'idle'}`)

// Focus returns to the icon when the pop-over closes.
watch(agentOpen, (o, was) => { if (!o && was) agentBtn.value?.focus({ preventScroll: true }) })
</script>

<template>
  <header class="header">
    <button
      ref="agentBtn"
      class="agent-btn"
      :aria-label="label"
      aria-haspopup="dialog"
      :aria-expanded="agentOpen ? 'true' : 'false'"
      aria-controls="agent-pop"
      @click="agentOpen = !agentOpen"
    >
      <AgentIcon :working="props.working" :waiting="props.waiting" />
    </button>
    <span class="proj">{{ props.project ?? 'No project' }}</span>
    <button
      v-if="props.changes"
      class="change-count"
      :aria-label="props.changes === 'many' ? 'Too many changes to list' : `${props.changes} changed ${props.changes === 1 ? 'file' : 'files'}. Open Changes`"
      @click="emit('go', 'changes')"
    >
      ±{{ props.changes }}
    </button>
    <AppMenu v-model:open="menuOpen" :view="props.view" :files="props.files" :file="props.file" @go="v => emit('go', v)" @file="p => emit('file', p)" />
  </header>
</template>
