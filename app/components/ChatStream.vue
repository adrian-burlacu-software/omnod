<script setup lang="ts">
import { usePinch } from '~/composables/usePinch'
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import type { Card, ChangeMoment, Item } from '~/composables/useOmnod'

const props = defineProps<{ items: readonly Item[], cards: readonly Card[], ended: boolean, empty: string, epoch: number, connected: boolean }>()
const emit = defineEmits<{
  allow: [id: string], deny: [id: string], answer: [id: string, answers: Record<string, string>], restart: [], diff: [path: string, at?: ChangeMoment]
}>()

const scroller = ref<HTMLElement | null>(null)
const inner = ref<HTMLElement | null>(null)
let pinned = true
let ro: ResizeObserver | null = null

let lastTop = 0
/**
 * Following the end: only the reader moving up stops it, never content growing. A scroll event can
 * land between a render that adds more than 48 px (a burst of change cards) and the resize
 * callback that follows the end; judging by distance alone would stop following there.
 */
const onScroll = () => {
  const el = scroller.value
  if (!el) return
  const top = el.scrollTop
  if (el.scrollHeight - top - el.clientHeight < 48) pinned = true
  else if (top < lastTop - 2 && !zoom.pinching()) pinned = false
  lastTop = top
}
const toBottom = () => {
  const el = scroller.value
  if (el && pinned) { el.scrollTop = el.scrollHeight; lastTop = el.scrollTop }
}

onMounted(() => {
  ro = new ResizeObserver(toBottom)
  if (inner.value) ro.observe(inner.value)
  if (scroller.value) ro.observe(scroller.value)
  nextTick(toBottom)
})
onBeforeUnmount(() => ro?.disconnect())

// Start again sits on the last line of the session; change cards that arrive after it end do not count.
const lastId = () => {
  for (let i = props.items.length - 1; i >= 0; i--) if (props.items[i]!.k !== 'change') return props.items[i]!.id
  return -1
}

// Pinch to zoom the chat text only (the page itself does not zoom). One finger still scrolls.
// Keep the reader's place: the entry under the pinch centre stays where it is on screen (unless the
// chat is pinned to its end, which it then follows).
const zoom = usePinch(scroller, 'chat', { anchor: '.stream-inner > *', keepPlace: () => !pinned })
</script>

<template>
  <main ref="scroller" class="stream" aria-label="Conversation" @scroll.passive="onScroll">
    <div ref="inner" class="stream-inner">
      <p v-if="empty && !items.length && !cards.length" class="empty">{{ empty }}</p>
      <slot v-if="!items.length && !cards.length" name="empty" />
      <ChatItem
        v-for="it in items" :key="it.id" :item="it"
        :can-restart="ended && it.id === lastId()"
        @restart="emit('restart')"
        @diff="(p, at) => emit('diff', p, at)"
      />
      <template v-for="c in cards" :key="`${c.id}:${epoch}`">
        <PermissionCard
          v-if="c.kind === 'permission'" :id="c.id" :tool="c.tool" :summary="c.summary" :plan="c.plan" :disabled="!connected"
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
