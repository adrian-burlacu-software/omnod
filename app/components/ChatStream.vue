<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Card, Item } from '~/composables/useOmnod'

const props = defineProps<{ items: readonly Item[], cards: readonly Card[], ended: boolean, empty: string, epoch: number, connected: boolean }>()
const emit = defineEmits<{
  allow: [id: string], deny: [id: string], answer: [id: string, answers: Record<string, string>], restart: []
}>()

const scroller = ref<HTMLElement | null>(null)
const inner = ref<HTMLElement | null>(null)
let pinned = true
let ro: ResizeObserver | null = null

const onScroll = () => {
  const el = scroller.value
  if (el) pinned = el.scrollHeight - el.scrollTop - el.clientHeight < 48
}
const toBottom = () => {
  const el = scroller.value
  if (el && pinned) el.scrollTop = el.scrollHeight
}

onMounted(() => {
  ro = new ResizeObserver(toBottom)
  if (inner.value) ro.observe(inner.value)
  if (scroller.value) ro.observe(scroller.value)
  nextTick(toBottom)
})
onBeforeUnmount(() => ro?.disconnect())

const lastId = () => props.items.at(-1)?.id ?? -1
</script>

<template>
  <main ref="scroller" class="stream" aria-label="Conversation" @scroll.passive="onScroll">
    <div ref="inner" class="stream-inner">
      <p v-if="empty && !items.length && !cards.length" class="empty">{{ empty }}</p>
      <ChatItem
        v-for="it in items" :key="it.id" :item="it"
        :can-restart="ended && it.id === lastId()"
        @restart="emit('restart')"
      />
      <template v-for="c in cards" :key="`${c.id}:${epoch}`">
        <PermissionCard
          v-if="c.kind === 'permission'" :id="c.id" :tool="c.tool" :summary="c.summary" :disabled="!connected"
          @allow="id => emit('allow', id)" @deny="id => emit('deny', id)"
        />
        <QuestionCard v-else :id="c.id" :questions="c.questions" :disabled="!connected" @answer="(id, a) => emit('answer', id, a)" />
      </template>
    </div>
  </main>
</template>

<style scoped>
.stream-inner { display: flex; flex-direction: column; gap: var(--s2); }
</style>
