<script setup lang="ts">
import { useChatScale } from '~/composables/useChatScale'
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

// Start again sits on the last line of the session; change cards that arrive after it end do not count.
const lastId = () => {
  for (let i = props.items.length - 1; i >= 0; i--) if (props.items[i]!.k !== 'change') return props.items[i]!.id
  return -1
}

// Pinch to zoom the chat text only (the page itself does not zoom). One finger still scrolls.
const zoom = useChatScale()
const touches = new Map<number, { x: number, y: number }>()
let pinch: { dist: number, scale: number } | null = null
const spread = () => {
  const [a, b] = [...touches.values()]
  return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
}
const centre = () => {
  const [a, b] = [...touches.values()]
  return a && b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : null
}
function onDown(e: PointerEvent) {
  if (e.pointerType !== 'touch') return
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (touches.size === 2) {
    const d = spread()
    pinch = d > 0 ? { dist: d, scale: zoom.state.scale } : null
  }
}
function onMove(e: PointerEvent) {
  if (!touches.has(e.pointerId)) return
  touches.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (!pinch || touches.size !== 2) return
  const c = centre()
  const el = scroller.value
  // Keep the reader's place: the entry under the pinch centre stays where it is on screen.
  const anchor = c && el && !pinned
    ? (document.elementFromPoint(c.x, c.y)?.closest('.stream-inner > *') as HTMLElement | null)
    : null
  const before = anchor?.getBoundingClientRect().top
  zoom.set(pinch.scale * (spread() / pinch.dist), false)
  if (anchor && el && before !== undefined) el.scrollTop += anchor.getBoundingClientRect().top - before
}
function onUp(e: PointerEvent) {
  if (!touches.delete(e.pointerId)) return
  if (pinch && touches.size < 2) {
    pinch = null
    zoom.set(zoom.state.scale) // saved once the pinch ends
  }
}
</script>

<template>
  <main ref="scroller" class="stream" aria-label="Conversation" @scroll.passive="onScroll"
    @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onUp"
  >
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
