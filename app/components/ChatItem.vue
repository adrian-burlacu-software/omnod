<script setup lang="ts">
// One stream entry. Its own component, so a text delta re-renders only this message.
import { computed, ref } from 'vue'
import type { ChangeMoment, Item } from '~/composables/useOmnod'
import { baseName } from '~/utils/changes'

const props = defineProps<{ item: Item, canRestart: boolean }>()
const emit = defineEmits<{ restart: [], diff: [path: string, at?: ChangeMoment] }>()

// A change card's counts: live from the Changes list while its turn runs, then frozen into the item
// by the server at that turn's end, so the card never changes afterwards (the user, 2026-12-11).
const { state } = useOmnod()
const counts = computed(() => {
  const it = props.item
  if (it.k !== 'change') return null
  if (it.live) {
    const f = state.changes?.files.find(x => x.path === it.path)
    return f ? { add: f.add, del: f.del, binary: !!f.binary, added: f.status === 'added' } : null
  }
  return typeof it.add === 'number' && typeof it.del === 'number' ? { add: it.add, del: it.del, binary: !!it.binary, added: !!it.added } : null
})
const countWords = computed(() => {
  const c = counts.value
  return !c ? '' : (c.added ? ', new file' : '') + (c.binary ? ', binary' : `, ${c.add} added, ${c.del} removed`)
})

// A tool step unfolds in place to its whole input and output (the user, 2026-12-12); folded at first.
const open = ref(false)
const tool = computed(() => (props.item.k === 'step' ? props.item.tool : undefined))
</script>

<template>
  <div v-if="item.k === 'user'" class="msg user">
    <span class="sr-only">You: </span><span>{{ item.text }}</span><ul v-if="item.files?.length" class="files" aria-label="Attached files">
      <li v-for="f in item.files" :key="f" class="file-chip" :title="f"><span aria-hidden="true">📎</span> {{ f.split('/').pop() }}</li>
    </ul>
  </div>
  <div v-else-if="item.k === 'agent'" class="msg agent"><span class="sr-only">Claude: </span>{{ item.text }}</div>
  <div v-else-if="item.k === 'step' && tool" class="step tool-step">
    <button class="step-toggle" :aria-expanded="open" @click="open = !open">{{ item.text }}</button>
    <div v-if="open" class="step-details">
      <!-- Visually hidden names, read before each block (aria-label on a <pre> is ignored). -->
      <p class="sr-only">Input</p>
      <pre class="step-in">{{ tool.input }}</pre>
      <template v-if="tool.output !== undefined">
        <p v-if="tool.error" class="step-label err">Error</p>
        <p class="sr-only">Output</p>
        <pre class="step-out" :class="{ err: tool.error }">{{ tool.output }}</pre>
        <p v-if="tool.cut" class="step-label">Output cut</p>
      </template>
      <p v-else-if="tool.running" class="step-label">Running…</p>
    </div>
  </div>
  <div v-else-if="item.k === 'step'" class="step">{{ item.text }}</div>
  <div v-else-if="item.k === 'note'" class="step" :class="{ err: item.tone === 'error' }">{{ item.text }}</div>
  <div v-else-if="item.k === 'stopped'" class="step">stopped</div>
  <ErrorCard
    v-else-if="item.k === 'error'"
    :title="item.title" :detail="item.detail" :can-restart="canRestart"
    @restart="emit('restart')"
  />
  <!-- A change card records that the file changed here: `✎ name +n −n`. No "no changes" state;
       tapping a frozen card with its moment opens the diff its counts describe (story 2.4); a live
       card, or an older one without a moment, opens the file's current diff. -->
  <button
    v-else-if="item.k === 'change'" class="change-card" :title="item.path"
    :aria-label="`Changed ${item.path}${countWords}. Open diff`"
    @click="item.at && !item.live ? emit('diff', item.path, item.at) : emit('diff', item.path)"
  >
    <span class="cfile-line"><span aria-hidden="true">✎</span> <span class="cname">{{ baseName(item.path) }}</span></span>
    <span v-if="counts" class="counts" aria-hidden="true">
      <span v-if="counts.added" class="cword">new</span>
      <span v-if="counts.binary" class="cword">binary</span>
      <template v-else>
        <span class="cadd">+{{ counts.add }}</span>
        <span class="cdel">−{{ counts.del }}</span>
      </template>
    </span>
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
