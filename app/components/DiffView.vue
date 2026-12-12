<script lang="ts">
/** The diffs' places while the file view opened from them shows (see savePlace). */
const places = new Map<string, { top: number, current: number }>()
</script>

<script setup lang="ts">
// One file's diff, full width over chat (Q1b): git's staged copy against the working file, in a
// read-only CodeMirror unified merge view. One column fits the phone's width; wrap and line numbers
// follow Settings (useCodeView) and unchanged lines are shaded in alternation, as in the file view;
// updates are applied as edits, so the view keeps its scroll position while the file changes.
// The nod bar (story 2.2) sits on top: next change steps through the view's own chunks, the one in
// view is outlined, and after a nod the view stays at the next remaining change.
// A change card's then-diff (story 2.4, `then`) is history: "As it was then", no nod bar, and a
// "Current diff" button while the file has a live change, which opens the live diff instead; a
// moment that is the same as now (the server's `current`) opens the live diff at once.
// Pinching the code sizes it (shared with the file view); double-tapping a line opens the file view
// there, read-only (a removed line: the line its removal sits before).
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChangeSet, Compartment, EditorState, StateEffect, StateField } from '@codemirror/state'
import { BlockType, EditorView, layer, RectangleMarker } from '@codemirror/view'
import { getChunks, getOriginalDoc, originalDocChangeEffect, unifiedMergeView, type Chunk } from '@codemirror/merge'
import { codeLanguage, codeTint as tint, codeViewOptions, normText as norm, readOnlyCode, textEdits as edit } from '~/utils/editor'
import { useCodeView } from '~/composables/useCodeView'
import { useOmnod, type ChangedFile, type ChangeMoment, type Diff } from '~/composables/useOmnod'
import { baseName, changeWords, dirName, nextChange } from '~/utils/changes'
import { usePinch } from '~/composables/usePinch'
import { DoubleTap } from '~/utils/doubleTap'

const props = defineProps<{ path: string, diff: Diff | null, file: ChangedFile | null, then?: boolean, at?: ChangeMoment | null }>()
/** `open`: a double-tapped line; `from`, a then-diff's working text, which that line counts in. */
const emit = defineEmits<{ back: [], current: [], open: [path: string, line: number, from?: string] }>()
const omnod = useOmnod()
const host = ref<HTMLElement | null>(null)
const backBtn = ref<HTMLButtonElement | null>(null)
let view: EditorView | null = null
const lang = new Compartment()
// Wrap and line numbers from Settings (line numbers count the working file's lines; removed lines
// have none): reconfigured in place when flipped, so the place stays.
const options = new Compartment()
// Unwrapped, a removed line can be longer than every working line: its band spans the longest one.
const unwrappedDeleted = EditorView.theme({ '.cm-deletedChunk': { minWidth: '100%', width: 'max-content' } })
const diffOptions = (o: { wrap: boolean, numbers: boolean }) => [codeViewOptions(o), o.wrap ? [] : unwrappedDeleted]
const code = useCodeView()

// The diff's own marks; the rest of the look is the shared code view (utils/editor.ts).
const theme = EditorView.theme({
  // Each line carries a `+`, `−` or blank mark in its own column: colour is never the only signal.
  '.cm-line': { padding: '0 var(--s2) 0 1.75em', position: 'relative' },
  '&.cm-merge-b .cm-changedLine': { backgroundColor: tint('--status-add', 16) },
  '&.cm-merge-b .cm-changedLine::before': { content: '"+"', position: 'absolute', left: '0.5em', color: 'var(--status-add)' },
  '&.cm-merge-b .cm-changedText': { background: tint('--status-add', 34) },
  '&.cm-merge-b .cm-deletedChunk': { backgroundColor: tint('--status-remove', 16), paddingLeft: '0' },
  '&.cm-merge-b .cm-deletedChunk .cm-deletedLine': { padding: '0 var(--s2) 0 1.75em', position: 'relative' },
  '&.cm-merge-b .cm-deletedChunk .cm-deletedLine::before': { content: '"−"', position: 'absolute', left: '0.5em', color: 'var(--status-remove)' },
  '&.cm-merge-b .cm-deletedChunk .cm-deletedText': { background: tint('--status-remove', 34) },
  '&.cm-merge-b .cm-changedLineGutter': { background: 'var(--status-add)' },
  '&.cm-merge-b .cm-deletedLineGutter': { background: 'var(--status-remove)' },
  // E02-REQ-07: the change in view, framed in the accent colour.
  '.cm-nod-layer': { pointerEvents: 'none', zIndex: '3' },
  '.cm-nod-current': { boxSizing: 'border-box', border: '2px solid var(--accent)', borderRadius: 'var(--r-sm)' },
}, { dark: true })

/** The change in view, by its place among the view's chunks (-1: none). */
const setCurrent = StateEffect.define<number>()
const currentField = StateField.define<number>({
  create: () => -1,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setCurrent)) v = e.value
    return v
  },
})

/** Top and bottom of a chunk in document coordinates: its new lines with the removed lines above. */
function chunkBox(v: EditorView, ch: Chunk) {
  const first = v.lineBlockAt(ch.fromB)
  let top = first.top
  let bottom = v.lineBlockAt(ch.endB).bottom
  // Only lines removed: the frame holds the removed lines, not the line after them.
  if (ch.fromB === ch.toB && Array.isArray(first.type)) {
    const w = first.type.filter(b => b.type !== BlockType.Text)
    if (w.length) { top = w[0]!.top; bottom = w[w.length - 1]!.bottom }
  }
  return { top, bottom }
}

const outline = layer({
  above: true,
  class: 'cm-nod-layer',
  markers(v) {
    const ch = getChunks(v.state)?.chunks[v.state.field(currentField)]
    if (!ch) return []
    const { top, bottom } = chunkBox(v, ch)
    const sc = v.scrollDOM.getBoundingClientRect()
    const ct = v.contentDOM.getBoundingClientRect()
    const baseLeft = sc.left - v.scrollDOM.scrollLeft
    const baseTop = sc.top - v.scrollDOM.scrollTop
    return [new RectangleMarker('cm-nod-current', ct.left - baseLeft, v.documentTop + top - baseTop, ct.width, Math.max(4, bottom - top))]
  },
  update: u => u.docChanged || u.viewportChanged || u.transactions.some(tr => tr.effects.length > 0),
})

let langFor = ''
async function render() {
  const d = props.diff
  if (!d || d.binary || d.note || d.path !== props.path || !host.value) {
    if (d?.binary || d?.note) destroy()
    return
  }
  const original = norm(d.staged)
  const working = norm(d.working)
  if (!view) {
    view = new EditorView({
      parent: host.value,
      state: EditorState.create({
        doc: working,
        extensions: [
          // First: the diff's marks win over the shared code view's line padding.
          theme,
          ...readOnlyCode(`Diff of ${props.path}`),
          unifiedMergeView({ original, mergeControls: false, gutter: true, syntaxHighlightDeletions: true }),
          lang.of([]),
          options.of(diffOptions({ ...code.state })),
          currentField,
          outline,
        ],
      }),
    })
    const path = props.path
    langFor = path
    syncChunks()
    const ext = await codeLanguage(path)
    if (view && langFor === path) {
      view.dispatch({ effects: lang.reconfigure(ext) })
      restorePlace()
    }
    return
  }
  // E02-REQ-03: an update is an edit to both copies, so the reader's place stays put.
  const cur = view.state.doc.toString()
  const was = getOriginalDoc(view.state).toString()
  const docEdit = edit(cur, working)
  const origEdit = edit(was, original)
  if (!docEdit && !origEdit) return
  view.dispatch({
    changes: docEdit ?? undefined,
    effects: origEdit ? originalDocChangeEffect(view.state, ChangeSet.of(origEdit, was.length)) : undefined,
  })
  syncChunks()
}

function destroy() {
  view?.destroy()
  view = null
  langFor = ''
  count.value = 0
}

// --- The nod bar (story 2.2) ---
const count = ref(0)
const current = ref(-1)
const busy = ref(false)
const chunkList = (): readonly Chunk[] => (view ? getChunks(view.state)?.chunks ?? [] : [])
const hashed = computed(() => !!props.diff?.stagedHash && !!props.diff.workingHash && props.diff.path === props.path)
/** Something to nod: the file is listed, or its diff still shows a change. */
const canFile = computed(() => hashed.value && !props.diff?.note && (!!props.file || count.value > 0))
/** One change at a time: text files with both copies only; binary and too-large files get whole-file nods. */
const canChange = computed(() => hashed.value && !props.diff?.binary && !props.diff?.note && props.diff?.working !== null)

/** The chunk count after the view changed; the change in view stays in range. */
function syncChunks() {
  const n = chunkList().length
  count.value = n
  if (current.value >= n) goTo(n ? 0 : -1, false)
}

/** Shows change `i`: outlines it and, with `scroll`, brings it to the top of the view. */
function goTo(i: number, scroll = true) {
  current.value = i
  const v = view
  if (!v) return
  const ch = chunkList()[i]
  v.dispatch({ effects: ch && scroll ? [setCurrent.of(i), EditorView.scrollIntoView(ch.fromB, { y: 'start', yMargin: 8 })] : [setCurrent.of(i)] })
  if (!ch || !scroll) return
  // The removed lines sit above the chunk's first line, which scrollIntoView aligns to. Once that
  // place is drawn (its heights measured, not estimated), line up the top of the whole change.
  requestAnimationFrame(() => {
    if (view !== v || v.state.field(currentField) !== i) return
    v.requestMeasure({
      read: vv => {
        const c = chunkList()[i]
        return c ? vv.documentTop + chunkBox(vv, c).top - vv.scrollDOM.getBoundingClientRect().top : null
      },
      write: (off, vv) => { if (off !== null && view === vv && Math.abs(off - 8) > 1) vv.scrollDOM.scrollTop += off - 8 },
    })
  })
}

/** E02-REQ-07: the next change, wrapping to the first. */
function next() {
  const n = chunkList().length
  if (n) goTo(nextChange(current.value, n))
}

async function nodFile(verdict: 'accept' | 'reject') {
  if (busy.value) return
  busy.value = true
  try {
    const r = await omnod.nod({ scope: 'file', verdict })
    // Nothing is left to nod here: back to the list for the next file.
    if (r.ok) emit('back')
  } finally {
    busy.value = false
  }
}

async function nodChange(verdict: 'accept' | 'reject') {
  const i = current.value
  const ch = chunkList()[i]
  if (busy.value || !ch) return
  busy.value = true
  try {
    const r = await omnod.nod({ scope: 'change', verdict, index: i, chunk: { fromA: ch.fromA, toA: ch.toA, fromB: ch.fromB, toB: ch.toB } })
    // The new diff came before the reply: stay at the next remaining change, the one now at `i`.
    await nextTick()
    await render()
    const n = chunkList().length
    if (r.ok) goTo(n ? i % n : -1)
  } finally {
    busy.value = false
  }
}

// Pinch the code to size it (the file view shares the size); the line under the fingers stays put.
const codeSize = usePinch(host, 'code', { anchor: '.cm-line', scroller: () => view?.scrollDOM ?? null })
// A new size (a pinch, or Settings): CodeMirror measures its lines again.
watch(() => codeSize.state.scale, () => view?.requestMeasure())

// --- Back from a double-tapped line: the diff comes back where it was ---
/** Each diff's place (scroll and change in view) when it left for the file view, by path and moment. */
const placeKey = () => `${props.path}|${props.at?.staged ?? ''}|${props.at?.working ?? ''}`
let leaving = false
function savePlace() {
  if (leaving && view) places.set(placeKey(), { top: view.scrollDOM.scrollTop, current: current.value })
  leaving = false
}
function restorePlace() {
  const v = view
  const saved = places.get(placeKey())
  if (!v || !saved) return
  places.delete(placeKey())
  if (saved.current >= 0 && saved.current < count.value) goTo(saved.current, false)
  v.scrollDOM.scrollTop = saved.top
  // Once CodeMirror has measured the lines, once more (its estimates may have moved it).
  v.requestMeasure({ read: () => null, write: (_, vv) => { if (view === vv) vv.scrollDOM.scrollTop = saved.top } })
}

// --- Double tap a line: the file view opens there, read-only (‹ back returns here) ---
/**
 * The working file's line under a tap: a doc line's own number; a removed line opens at the line its
 * removal sits before. Null for a deleted file (nothing to open) or a tap on no line.
 */
function lineAt(target: EventTarget | null): number | null {
  const v = view
  const d = props.diff
  if (!v || !d || d.working === null || d.status === 'deleted') return null
  const el = target instanceof Element ? target : null
  const block = el?.closest('.cm-deletedChunk') ?? el?.closest('.cm-line')
  // Only a line itself: blank space under the text and the gutter are no line (no nearest-position
  // guess from the coordinates, which would always find one).
  if (!block || !v.contentDOM.contains(block)) return null
  let pos: number
  try { pos = v.posAtDOM(block) } catch { return null }
  return v.state.doc.lineAt(Math.min(pos, v.state.doc.length)).number
}
const taps = new DoubleTap()
let tapScroll = 0
function onTapDown(e: PointerEvent) {
  leaving = false
  if (taps.down(e.pointerId, e.clientX, e.clientY, e.timeStamp)) tapScroll = view?.scrollDOM.scrollTop ?? 0
}
function onTapUp(e: PointerEvent) {
  // A scroll is not a tap: the view moved under the finger.
  const scrolled = Math.abs((view?.scrollDOM.scrollTop ?? 0) - tapScroll) > 2
  if (!taps.up(e.pointerId, e.clientX, e.clientY, e.timeStamp, scrolled)) return
  const line = lineAt(e.target)
  if (!line || !view) return
  leaving = true
  if (props.then) emit('open', props.path, line, view.state.doc.toString())
  else emit('open', props.path, line)
}
function onTapCancel(e: PointerEvent) { taps.cancel(e.pointerId) }

watch(() => [props.path, !!props.then], () => { destroy(); current.value = -1 })
watch(() => props.diff, () => { void nextTick(render) })
// The user, 2026-12-12: a change card's moment that is the same as now opens the live diff instead,
// with its nod bar (app.vue replaces this layer, so ‹ back still goes where it went).
watch(() => props.diff, (d) => {
  if (props.then && d?.then && d.current && d.path === props.path) emit('current')
}, { immediate: true })
watch(() => ({ ...code.state }), o => { view?.dispatch({ effects: options.reconfigure(diffOptions(o)) }) })
// A stale refusal: rebuild from the new copies, so the changes are counted as the server counts them.
watch(() => omnod.state.diffRebuild, async () => {
  const keep = current.value
  destroy()
  await nextTick()
  await render()
  const n = chunkList().length
  if (keep >= 0 && n) goTo(Math.min(keep, n - 1))
  else current.value = -1
})
onMounted(() => {
  backBtn.value?.focus({ preventScroll: true })
  void render()
})
onBeforeUnmount(() => { savePlace(); destroy() })
</script>

<template>
  <section class="diff-screen" role="dialog" aria-labelledby="diff-title">
    <div class="diff-head">
      <button ref="backBtn" class="iconbtn" aria-label="Back to Changes" @click="emit('back')">‹</button>
      <h1 id="diff-title" class="diff-title">
        <span class="cname">{{ baseName(path) }}</span>
        <span v-if="dirName(path)" class="cdir">{{ dirName(path) }}</span>
        <span v-if="then" class="sr-only">: as it was then</span>
        <span v-else class="sr-only">: {{ changeWords(file) }}</span>
      </h1>
      <template v-if="!then">
        <ChangeCounts v-if="file" :file="file" />
        <span v-else class="cword" aria-hidden="true">no changes</span>
      </template>
      <!-- Story 2.4: a change card's moment is history: no bar (the user wanted the room), just a
           word in the header and, when the file has a live change, a way to it. -->
      <template v-else>
        <span class="cword" aria-hidden="true">then</span>
        <button v-if="file" class="btn then-current" aria-label="Current diff" @click="emit('current')">now ›</button>
      </template>
    </div>
    <NodBar
      v-if="!then && diff && !diff.note"
      :file="canFile" :changes="canChange" :count="count" :current="current" :busy="busy"
      @file="nodFile" @next="next" @change="nodChange"
    />
    <p v-if="!diff" class="status-line wait diff-note">Loading…</p>
    <p v-else-if="diff.note" class="status-line wait diff-note">{{ diff.note }}</p>
    <p v-else-if="diff.binary" class="status-line wait diff-note">Binary or too large to show</p>
    <div
      v-show="diff && !diff.binary && !diff.note" ref="host" class="diff-body"
      @pointerdown="onTapDown" @pointerup="onTapUp" @pointercancel="onTapCancel"
    />
  </section>
</template>
