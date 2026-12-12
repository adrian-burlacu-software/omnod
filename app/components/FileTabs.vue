<script setup lang="ts">
// The file view's tabs (E03-REQ-03): one per open file, in the order opened, the one showing marked.
// Each tab has its own ✕; closing the last returns to chat (app.vue). Only the strip scrolls sideways.
// A tab with unsaved hand edits (story 3.3) is marked with a dot and says so to screen readers.
import { baseName, dirName } from '~/utils/changes'

defineProps<{ files: readonly string[], current: string | null, dirty?: readonly string[] }>()
const emit = defineEmits<{ select: [path: string], close: [path: string] }>()
</script>

<template>
  <div class="ftabs" role="tablist" aria-label="Open files">
    <div v-for="f in files" :key="f" class="ftab" :class="{ on: f === current, unsaved: dirty?.includes(f) }">
      <button
        role="tab"
        class="ftab-name"
        :aria-selected="f === current ? 'true' : 'false'"
        :aria-label="dirty?.includes(f) ? `${f}, unsaved edits` : f"
        :title="f"
        @click="emit('select', f)"
      >
        <span v-if="dirty?.includes(f)" class="ftab-dot" aria-hidden="true">●</span>{{ baseName(f) }}<span v-if="dirName(f) && files.some(o => o !== f && baseName(o) === baseName(f))" class="cdir ftab-dir">{{ dirName(f) }}</span>
      </button>
      <button class="ftab-close" :aria-label="`Close ${f}`" @click="emit('close', f)">✕</button>
    </div>
  </div>
</template>

<style scoped>
.ftab-dot { color: var(--status-waiting); margin-right: var(--s1); font-size: 0.625rem; vertical-align: middle; }
</style>
