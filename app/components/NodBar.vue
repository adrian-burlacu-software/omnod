<script setup lang="ts">
// The nod bar at the top of the diff screen (story 2.2): accept or reject the whole file, then next
// change with accept and reject for the change in view. No list of changes (the user, 2026-12-11).
// Every target is at least 44 px; colour is never the only signal (✓ / ✗ and the accessible names).
const props = defineProps<{
  /** the file has something to nod */
  file: boolean
  /** per-change nods are offered (text file, both copies) */
  changes: boolean
  /** how many changes the diff shows, and the one in view (-1: none yet) */
  count: number
  current: number
  /** a nod is on its way: no second one until it is answered */
  busy: boolean
}>()
const emit = defineEmits<{ file: [verdict: 'accept' | 'reject'], next: [], change: [verdict: 'accept' | 'reject'] }>()
const picked = () => props.current >= 0 && props.current < props.count
</script>

<template>
  <div class="nod-bar" role="toolbar" aria-label="Accept or reject">
    <div class="nod-group" role="group" aria-label="Whole file">
      <button class="nod-btn allow" :disabled="!file || busy" aria-label="Accept file" @click="emit('file', 'accept')">✓ file</button>
      <button class="nod-btn deny" :disabled="!file || busy" aria-label="Reject file" @click="emit('file', 'reject')">✗ file</button>
    </div>
    <div v-if="changes && count > 0" class="nod-group" role="group" aria-label="One change">
      <button
        class="nod-btn next" :disabled="busy"
        :aria-label="`Next change, ${current >= 0 ? current + 1 : 0} of ${count}`"
        @click="emit('next')"
      >
        ↓ <span class="nod-pos">{{ current >= 0 ? current + 1 : '–' }}/{{ count }}</span>
      </button>
      <button
        class="nod-btn allow" :disabled="!picked() || busy"
        :aria-label="picked() ? `Accept change ${current + 1}` : 'Accept change: pick one with next change first'"
        @click="emit('change', 'accept')"
      >✓</button>
      <button
        class="nod-btn deny" :disabled="!picked() || busy"
        :aria-label="picked() ? `Reject change ${current + 1}` : 'Reject change: pick one with next change first'"
        @click="emit('change', 'reject')"
      >✗</button>
    </div>
  </div>
</template>
