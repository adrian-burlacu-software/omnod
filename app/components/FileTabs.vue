<script setup lang="ts">
// The file view's tabs (E03-REQ-03): one per open file, in the order opened, the one showing marked.
// Each tab has its own ✕; closing the last returns to chat (app.vue). Only the strip scrolls sideways.
import { baseName, dirName } from '~/utils/changes'

defineProps<{ files: readonly string[], current: string | null }>()
const emit = defineEmits<{ select: [path: string], close: [path: string] }>()
</script>

<template>
  <div class="ftabs" role="tablist" aria-label="Open files">
    <div v-for="f in files" :key="f" class="ftab" :class="{ on: f === current }">
      <button
        role="tab"
        class="ftab-name"
        :aria-selected="f === current ? 'true' : 'false'"
        :aria-label="f"
        :title="f"
        @click="emit('select', f)"
      >
        {{ baseName(f) }}<span v-if="dirName(f) && files.some(o => o !== f && baseName(o) === baseName(f))" class="cdir ftab-dir">{{ dirName(f) }}</span>
      </button>
      <button class="ftab-close" :aria-label="`Close ${f}`" @click="emit('close', f)">✕</button>
    </div>
  </div>
</template>
