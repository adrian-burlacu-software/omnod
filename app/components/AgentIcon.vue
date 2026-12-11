<script setup lang="ts">
// The pixel creature. Decorative: the header button around it carries the accessible name.
import { computed } from 'vue'
import { SPRITE, spritePixels } from '~/utils/sprite.js'

const props = defineProps<{ working: boolean, waiting: boolean }>()
const pixels = spritePixels()
const w = SPRITE[0]?.length ?? 0
const h = SPRITE.length
const word = computed(() => (props.waiting ? 'waiting' : props.working ? 'working' : 'idle'))
</script>

<template>
  <span class="agent-icon" :class="{ working: working && !waiting, waiting }" aria-hidden="true">
    <svg :viewBox="`-1 -1 ${w + 2} ${h + 2}`" shape-rendering="crispEdges">
      <rect
        v-for="([x, y], i) in pixels" :key="i"
        :x="x" :y="y" width="1" height="1"
        :fill="waiting ? 'var(--ink-strong)' : 'currentColor'"
      />
    </svg>
    <span class="state-word rm-only">{{ word }}</span>
  </span>
</template>

<style scoped>
.rm-only { display: none; }
@media (prefers-reduced-motion: reduce) { .rm-only { display: inline; } }
</style>
