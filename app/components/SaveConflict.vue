<script setup lang="ts">
// A refused save (story 3.3, E03-REQ-08): the file changed on disk after the user started editing.
// The disk's (Claude's) version against the user's, as a read-only diff (the disk's as the original,
// the user's as the document), and three choices; nothing is lost until the user picks one:
// Keep mine (writes the user's text over the version shown, checked against it), Take Claude's
// (drops the draft), Back to editing (the draft stays; the next Save is checked against this version).
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { unifiedMergeView } from '@codemirror/merge'
import { codeLanguage, codeTint as tint, codeViewOptions, normText, readOnlyCode } from '~/utils/editor'
import { useCodeView } from '~/composables/useCodeView'

const props = defineProps<{ path: string, mine: string, theirs: string | null, deleted?: boolean, saving?: boolean }>()
const emit = defineEmits<{ keep: [], take: [], back: [] }>()
const host = ref<HTMLElement | null>(null)
let view: EditorView | null = null
const lang = new Compartment()
const options = new Compartment()
const code = useCodeView()

// The same marks as the diff: + lines are the user's, − lines the disk's.
const theme = EditorView.theme({
  '.cm-line': { padding: '0 var(--s2) 0 1.75em', position: 'relative' },
  '&.cm-merge-b .cm-changedLine': { backgroundColor: tint('--status-add', 16) },
  '&.cm-merge-b .cm-changedLine::before': { content: '"+"', position: 'absolute', left: '0.5em', color: 'var(--status-add)' },
  '&.cm-merge-b .cm-changedText': { background: tint('--status-add', 34) },
  '&.cm-merge-b .cm-deletedChunk': { backgroundColor: tint('--status-remove', 16), paddingLeft: '0' },
  '&.cm-merge-b .cm-deletedChunk .cm-deletedLine': { padding: '0 var(--s2) 0 1.75em', position: 'relative' },
  '&.cm-merge-b .cm-deletedChunk .cm-deletedLine::before': { content: '"−"', position: 'absolute', left: '0.5em', color: 'var(--status-remove)' },
  '&.cm-merge-b .cm-deletedChunk .cm-deletedText': { background: tint('--status-remove', 34) },
}, { dark: true })

async function build() {
  view?.destroy()
  view = null
  if (!host.value) return
  view = new EditorView({
    parent: host.value,
    state: EditorState.create({
      doc: normText(props.mine),
      extensions: [
        theme,
        ...readOnlyCode(`Your version of ${props.path} against the file on disk`),
        unifiedMergeView({ original: normText(props.theirs ?? ''), mergeControls: false, gutter: true, syntaxHighlightDeletions: true }),
        lang.of([]),
        options.of(codeViewOptions({ ...code.state })),
      ],
    }),
  })
  const v = view
  const ext = await codeLanguage(props.path)
  if (view === v) v.dispatch({ effects: lang.reconfigure(ext) })
}

watch(() => [props.mine, props.theirs], () => { void build() })
watch(() => ({ ...code.state }), o => { view?.dispatch({ effects: options.reconfigure(codeViewOptions(o)) }) })
onMounted(() => { void build() })
onBeforeUnmount(() => { view?.destroy(); view = null })
</script>

<template>
  <section class="save-conflict" aria-label="The file changed since you started editing">
    <div class="conflict-head">
      <p class="conflict-why" role="alert">
        <template v-if="deleted">Claude deleted this file since you started. Your version is kept.</template>
        <template v-else-if="theirs === null">The file changed since you started, and can't be shown. Your version is kept.</template>
        <template v-else>The file changed since you started. <span class="conflict-key"><span class="k-add">+</span> yours, <span class="k-del">−</span> on disk</span></template>
      </p>
      <div class="conflict-actions">
        <button class="btn primary" :disabled="saving" @click="emit('keep')">Keep mine</button>
        <button class="btn" :disabled="saving" @click="emit('take')">Take Claude's</button>
        <button class="btn" :disabled="saving" @click="emit('back')">Back to editing</button>
      </div>
    </div>
    <div ref="host" class="diff-body conflict-body" />
  </section>
</template>

<style scoped>
.save-conflict { display: flex; flex-direction: column; flex: 1; min-height: 0; }
.conflict-head { padding: var(--s2) var(--s3); border-bottom: 1px solid var(--border-frame); display: flex; flex-direction: column; gap: var(--s2); }
.conflict-why { margin: 0; color: var(--ink-strong); }
.conflict-key { color: var(--ink-secondary); font-family: var(--font-mono); font-size: 0.8125rem; white-space: nowrap; }
.k-add { color: var(--status-add); }
.k-del { color: var(--status-remove); }
.conflict-actions { display: flex; gap: var(--s2); flex-wrap: wrap; }
.conflict-actions .btn { flex: 1 1 auto; min-height: var(--touch, 44px); }
.conflict-body { flex: 1; min-height: 0; }
</style>
