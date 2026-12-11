<script setup lang="ts">
// One file's diff, full width over chat (Q1b): git's staged copy against the working file, in a
// read-only CodeMirror unified merge view. One column with wrapped lines fits the phone's width;
// updates are applied as edits, so the view keeps its scroll position while the file changes.
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ChangeSet, Compartment, EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language'
import { diff as diffTexts, getOriginalDoc, originalDocChangeEffect, unifiedMergeView } from '@codemirror/merge'
import { tags as t } from '@lezer/highlight'
import type { ChangedFile, Diff } from '~/composables/useOmnod'
import { baseName, changeWords, dirName } from '~/utils/changes'

const props = defineProps<{ path: string, diff: Diff | null, file: ChangedFile | null }>()
const emit = defineEmits<{ back: [] }>()
const host = ref<HTMLElement | null>(null)
const backBtn = ref<HTMLButtonElement | null>(null)
let view: EditorView | null = null
const lang = new Compartment()

/** The language pack for a file name, loaded on demand. */
async function languageFor(path: string): Promise<Extension> {
  const ext = path.toLowerCase().split('.').pop() ?? ''
  switch (ext) {
    case 'js': case 'mjs': case 'cjs': case 'jsx':
      return (await import('@codemirror/lang-javascript')).javascript({ jsx: true })
    case 'ts': case 'mts': case 'cts':
      return (await import('@codemirror/lang-javascript')).javascript({ typescript: true })
    case 'tsx':
      return (await import('@codemirror/lang-javascript')).javascript({ typescript: true, jsx: true })
    case 'vue': return (await import('@codemirror/lang-vue')).vue()
    case 'css': return (await import('@codemirror/lang-css')).css()
    case 'html': case 'htm': return (await import('@codemirror/lang-html')).html()
    case 'json': return (await import('@codemirror/lang-json')).json()
    case 'md': case 'markdown': return (await import('@codemirror/lang-markdown')).markdown()
    case 'py': return (await import('@codemirror/lang-python')).python()
    default: return []
  }
}

// Syntax colours from the theme's own roles (DESIGN.md tokens).
const highlight = HighlightStyle.define([
  { tag: [t.keyword, t.modifier, t.operatorKeyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword], color: 'var(--accent)' },
  { tag: [t.string, t.special(t.string), t.regexp], color: 'var(--status-add)' },
  { tag: [t.number, t.bool, t.null, t.atom], color: 'var(--status-waiting)' },
  { tag: [t.comment, t.lineComment, t.blockComment], color: 'var(--ink-secondary)', fontStyle: 'italic' },
  { tag: [t.typeName, t.className, t.namespace], color: 'var(--status-waiting)' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.definition(t.variableName)], color: 'var(--ink-strong)' },
  { tag: [t.tagName], color: 'var(--status-remove)' },
  { tag: [t.attributeName, t.propertyName], color: 'var(--ink-primary)' },
  { tag: [t.heading], color: 'var(--ink-strong)', fontWeight: 'bold' },
  { tag: [t.link, t.url], color: 'var(--accent)', textDecoration: 'underline' },
  { tag: [t.emphasis], fontStyle: 'italic' },
  { tag: [t.strong], fontWeight: 'bold' },
])

const tint = (v: string, pct: number) => `color-mix(in srgb, var(${v}) ${pct}%, transparent)`
const theme = EditorView.theme({
  '&': { color: 'var(--ink-primary)', backgroundColor: 'var(--surface-base)', height: '100%', fontSize: '0.875rem' },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.5', overflowX: 'hidden' },
  '.cm-content': { padding: '0 0 var(--s4)' },
  // Each line carries a `+`, `−` or blank mark in its own column: colour is never the only signal.
  '.cm-line': { padding: '0 var(--s2) 0 1.75em', position: 'relative' },
  '&.cm-merge-b .cm-changedLine': { backgroundColor: tint('--status-add', 16) },
  '&.cm-merge-b .cm-changedLine::before': { content: '"+"', position: 'absolute', left: '0.5em', color: 'var(--status-add)' },
  '&.cm-merge-b .cm-changedText': { background: tint('--status-add', 34) },
  '&.cm-merge-b .cm-deletedChunk': { backgroundColor: tint('--status-remove', 16), paddingLeft: '0' },
  '&.cm-merge-b .cm-deletedChunk .cm-deletedLine': { padding: '0 var(--s2) 0 1.75em', position: 'relative', whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' },
  '&.cm-merge-b .cm-deletedChunk .cm-deletedLine::before': { content: '"−"', position: 'absolute', left: '0.5em', color: 'var(--status-remove)' },
  '&.cm-merge-b .cm-deletedChunk .cm-deletedText': { background: tint('--status-remove', 34) },
  '.cm-gutters': { backgroundColor: 'var(--surface-sunken)', border: 'none' },
  '&.cm-merge-b .cm-changedLineGutter': { background: 'var(--status-add)' },
  '&.cm-merge-b .cm-deletedLineGutter': { background: 'var(--status-remove)' },
}, { dark: true })

const norm = (s: string | null) => (s ?? '').replace(/\r\n?/g, '\n')

/** The edits turning `a` into `b`, range by range (one big replacement would lose the scroll place), or null when equal. */
function edit(a: string, b: string) {
  if (a === b) return null
  return diffTexts(a, b, { timeout: 200 }).map(c => ({ from: c.fromA, to: c.toA, insert: b.slice(c.fromB, c.toB) }))
}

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
          EditorState.readOnly.of(true),
          EditorView.editable.of(false),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({ 'aria-label': `Diff of ${props.path}` }),
          unifiedMergeView({ original, mergeControls: false, gutter: true, syntaxHighlightDeletions: true }),
          lang.of([]),
          syntaxHighlighting(highlight),
          theme,
        ],
      }),
    })
    const path = props.path
    langFor = path
    const ext = await languageFor(path)
    if (view && langFor === path) view.dispatch({ effects: lang.reconfigure(ext) })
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
}

function destroy() {
  view?.destroy()
  view = null
  langFor = ''
}

watch(() => props.path, () => destroy())
watch(() => props.diff, () => { void nextTick(render) })
onMounted(() => {
  backBtn.value?.focus({ preventScroll: true })
  void render()
})
onBeforeUnmount(destroy)
</script>

<template>
  <section class="diff-screen" role="dialog" aria-labelledby="diff-title">
    <div class="diff-head">
      <button ref="backBtn" class="iconbtn" aria-label="Back to Changes" @click="emit('back')">‹</button>
      <h1 id="diff-title" class="diff-title">
        <span class="cname">{{ baseName(path) }}</span>
        <span v-if="dirName(path)" class="cdir">{{ dirName(path) }}</span>
        <span class="sr-only">: {{ changeWords(file) }}</span>
      </h1>
      <ChangeCounts v-if="file" :file="file" />
      <span v-else class="cword" aria-hidden="true">no changes</span>
    </div>
    <p v-if="!diff" class="status-line wait diff-note">Loading…</p>
    <p v-else-if="diff.note" class="status-line wait diff-note">{{ diff.note }}</p>
    <p v-else-if="diff.binary" class="status-line wait diff-note">Binary or too large to show</p>
    <div v-show="diff && !diff.binary && !diff.note" ref="host" class="diff-body" />
  </section>
</template>
