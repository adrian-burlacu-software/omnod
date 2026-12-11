<script setup lang="ts">
// One stream entry. Its own component, so a text delta re-renders only this message.
import type { Item } from '~/composables/useOmnod'

defineProps<{ item: Item, canRestart: boolean }>()
const emit = defineEmits<{ restart: [] }>()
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
  <div v-else-if="item.k === 'ended'" class="step ended">
    session ended
    <button v-if="canRestart" class="btn primary" @click="emit('restart')">Start again</button>
  </div>
</template>

<style scoped>
.ended { display: flex; align-items: center; gap: var(--s3); flex-wrap: wrap; }
.ended .btn { flex: 0 1 auto; }
</style>
