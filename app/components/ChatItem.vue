<script setup lang="ts">
// One stream entry. Its own component, so a text delta re-renders only this message.
import { computed } from 'vue'
import type { Item } from '~/composables/useOmnod'
import { baseName, changeWords } from '~/utils/changes'

const props = defineProps<{ item: Item, canRestart: boolean }>()
const emit = defineEmits<{ restart: [], diff: [path: string] }>()

// A change card's counts come live from the Changes list; gone from it means "no changes".
const { state } = useOmnod()
const changed = computed(() => props.item.k === 'change' ? state.changes?.files.find(f => f.path === (props.item as { path: string }).path) ?? null : null)
</script>

<template>
  <div v-if="item.k === 'user'" class="msg user">
    <span class="sr-only">You: </span><span>{{ item.text }}</span><ul v-if="item.files?.length" class="files" aria-label="Attached files">
      <li v-for="f in item.files" :key="f" class="file-chip" :title="f"><span aria-hidden="true">📎</span> {{ f.split('/').pop() }}</li>
    </ul>
  </div>
  <div v-else-if="item.k === 'agent'" class="msg agent"><span class="sr-only">Claude: </span>{{ item.text }}</div>
  <div v-else-if="item.k === 'step'" class="step">{{ item.text }}</div>
  <div v-else-if="item.k === 'note'" class="step" :class="{ err: item.tone === 'error' }">{{ item.text }}</div>
  <div v-else-if="item.k === 'stopped'" class="step">stopped</div>
  <ErrorCard
    v-else-if="item.k === 'error'"
    :title="item.title" :detail="item.detail" :can-restart="canRestart"
    @restart="emit('restart')"
  />
  <button
    v-else-if="item.k === 'change'" class="change-card" :title="item.path"
    :aria-label="`Changed ${item.path}: ${changeWords(changed)}. Open diff`"
    @click="emit('diff', item.path)"
  >
    <span class="cname">{{ baseName(item.path) }}</span>
    <ChangeCounts v-if="changed" :file="changed" />
    <span v-else-if="state.changes" class="cword" aria-hidden="true">no changes</span>
  </button>
  <div v-else-if="item.k === 'ended'" class="step ended">
    session ended
    <button v-if="canRestart" class="btn primary" @click="emit('restart')">Start again</button>
  </div>
</template>

<style scoped>
.ended { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; }
.ended .btn { flex: 0 1 auto; }
</style>
