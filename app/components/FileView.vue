<script setup lang="ts">
// One project file, full width over chat (E03-REQ-02): CodeMirror with the diff's theme and
// languages (utils/editor.ts), shaded alternate lines, and wrap and line numbers as set in Settings
// (useCodeView, applied in place when flipped). The server resends the file when it changes; an
// update is applied as edits, so the reader keeps their place. Tabs for every open file and ‹ back
// sit on top (E03-REQ-03). `line` (a text search's hit, story 3.2): once the text is in, that line
// is centred and marked.
// Fix by hand (story 3.3): read-only until ✎; then the header has Save and ✕ (stop editing, the
// draft stays). While a draft exists the editor shows it, never the disk's newer text: a notice
// says the file changed and that Save will show both versions. A refused save shows SaveConflict.
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Compartment, EditorState, Transaction } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { isDirty, type Draft, type OpenFile } from '~/composables/useOmnod'
import { useCodeView } from '~/composables/useCodeView'
import { codeLanguage, codeView, codeViewOptions, editHistory, editMode, markedLine, markLine, normText, readOnlyMode, textEdits } from '~/utils/editor'
import SaveConflict from '~/components/SaveConflict.vue'
import { usePinch } from '~/composables/usePinch'

const props = defineProps<{ path: string, file: OpenFile | null, files: readonly string[], line?: number, draft?: Draft | null, dirty?: readonly string[] }>()
const emit = defineEmits<{
  back: [], select: [path: string], close: [path: string]
  edit: [path: string], text: [path: string, text: string], stopEdit: [path: string], save: [path: string], discard: [path: string]
  keepMine: [path: string], takeTheirs: [path: string], backToEditing: [path: string]
}>()
const host = ref<HTMLElement | null>(null)
const backBtn = ref<HTMLButtonElement | null>(null)
let view: EditorView | null = null
const lang = new Compartment()
// Wrap and line numbers from Settings: reconfigured in place when flipped, so the place stays.
const options = new Compartment()
// Read-only or editable (story 3.3): reconfigured in place, so the place and the text stay.
const mode = new Compartment()
const code = useCodeView()
let langFor = ''
/** The editor's own changes from props are not the user's typing. */
let applying = false

const draft = computed(() => (props.draft && props.draft.path === props.path ? props.draft : null))
const editing = computed(() => !!draft.value?.editing && !draft.value.conflict)
const dirty = computed(() => isDirty(draft.value))
/** ✎ is offered for text Omnod can write back (the read carries its hash). */
const editable = computed(() => !!props.file && props.file.path === props.path && props.file.text !== null && !!props.file.hash)

/** What the editor shows: the draft while there is one, else the file on disk. */
function shownText(): string | null {
  if (draft.value) return draft.value.text
  const f = props.file
  if (!f || f.path !== props.path || f.text === null) return null
  return normText(f.text)
}

async function render() {
  const text = shownText()
  if (text === null || !host.value) {
    if (text === null && props.file && props.file.path === props.path && props.file.text === null) destroy()
    return
  }
  if (!view) {
    view = new EditorView({
      parent: host.value,
      state: EditorState.create({
        doc: text,
        extensions: [
          mode.of(editing.value ? editMode : readOnlyMode),
          editHistory,
          ...codeView(props.path),
          markedLine,
          lang.of([]),
          options.of(codeViewOptions({ ...code.state })),
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !applying) emit('text', props.path, u.state.doc.toString())
          }),
        ],
      }),
    })
    showLine()
    const path = props.path
    langFor = path
    const ext = await codeLanguage(path)
    if (view && langFor === path) {
      view.dispatch({ effects: lang.reconfigure(ext) })
      // The language can change line heights a little: centre the hit again.
      showLine()
    }
    return
  }
  // The agent changed the file (or the draft went): edits in place, so the scroll position stays.
  const changes = textEdits(view.state.doc.toString(), text)
  if (changes) {
    applying = true
    try { view.dispatch({ changes, annotations: Transaction.addToHistory.of(false) }) } finally { applying = false }
  }
}

/** Centres and marks the `line` prop's line (or clears the mark). */
function showLine() {
  if (view) view.dispatch({ effects: markLine(view.state, props.line) })
}

function destroy() {
  view?.destroy()
  view = null
  langFor = ''
}

watch(() => props.path, () => destroy())
watch(() => props.file, () => { void nextTick(render) })
watch(() => draft.value?.text, () => { void nextTick(render) })
watch(() => !!draft.value, () => { void nextTick(render) })
watch(editing, (on) => {
  view?.dispatch({ effects: mode.reconfigure(on ? editMode : readOnlyMode) })
  // Stopped editing: the keyboard goes.
  if (!on) view?.contentDOM.blur()
})
watch(() => props.line, () => showLine())
// Pinch the code to size it (the diff shares the size); the line under the fingers stays put.
const codeSize = usePinch(host, 'code', { anchor: '.cm-line', scroller: () => view?.scrollDOM ?? null })
// A new size (a pinch, or Settings): CodeMirror measures its lines again.
watch(() => codeSize.state.scale, () => view?.requestMeasure())
watch(() => ({ ...code.state }), o => { view?.dispatch({ effects: options.reconfigure(codeViewOptions(o)) }) })
onMounted(() => {
  backBtn.value?.focus({ preventScroll: true })
  void render()
})
onBeforeUnmount(destroy)
</script>

<template>
  <section class="diff-screen file-screen" role="dialog" :aria-label="`File ${path}`">
    <div class="diff-head file-head">
      <button ref="backBtn" class="iconbtn" aria-label="Back" @click="emit('back')">‹</button>
      <FileTabs :files="files" :current="path" :dirty="props.dirty" @select="p => emit('select', p)" @close="p => emit('close', p)" />
      <template v-if="editing">
        <button class="iconbtn file-act file-save" aria-label="Save" :disabled="!dirty || draft?.saving" @click="emit('save', path)">Save</button>
        <button class="iconbtn file-act" aria-label="Stop editing" @click="emit('stopEdit', path)">✕</button>
      </template>
      <button v-else-if="!draft?.conflict && (editable || draft)" class="iconbtn file-act" aria-label="Edit" @click="emit('edit', path)">✎</button>
      <span v-else-if="!draft && file && file.path === path && file.readonly" class="status-line wait file-ro">{{ file.readonly }}</span>
    </div>
    <template v-if="draft">
      <p v-if="draft.diskChanged && !draft.conflict" class="status-line wait file-notice" role="status">
        The file changed on disk. Save will show both versions.
      </p>
      <div v-if="!draft.editing && dirty && !draft.conflict" class="file-notice file-unsaved">
        <span class="status-line wait">Unsaved edits</span>
        <button class="btn" @click="emit('discard', path)">Discard</button>
      </div>
    </template>
    <template v-if="!draft">
      <p v-if="!file || file.path !== path" class="status-line wait diff-note">Loading…</p>
      <p v-else-if="file.deleted" class="status-line wait diff-note">This file was deleted</p>
      <p v-else-if="file.note" class="status-line wait diff-note">{{ file.note }}</p>
      <p v-else-if="file.binary" class="status-line wait diff-note">Binary or too large to show</p>
    </template>
    <SaveConflict
      v-if="draft?.conflict"
      :path="path"
      :mine="draft.text"
      :theirs="draft.conflict.text"
      :deleted="!!draft.conflict.deleted"
      :saving="draft.saving"
      @keep="emit('keepMine', path)"
      @take="emit('takeTheirs', path)"
      @back="emit('backToEditing', path)"
    />
    <div v-show="!draft?.conflict && (draft || (file && file.path === path && file.text !== null))" ref="host" class="diff-body" />
  </section>
</template>

<style scoped>
.file-act { flex: none; color: var(--accent); background: none; border: 0; font: 0.875rem/1.3 var(--font-mono); padding: 0 var(--s2); }
.file-act:disabled { opacity: 0.45; }
.file-save { border: 1px solid var(--accent); border-radius: var(--r-sm); min-height: calc(var(--touch) - var(--s2)); margin: 0 var(--s1); }
.file-ro { flex: none; max-width: 40%; padding: 0 var(--s2); font-size: 0.75rem; }
.file-notice { margin: 0; padding: var(--s1) var(--s3); border-bottom: 1px solid var(--border-frame); }
.file-unsaved { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); }
.file-unsaved .btn { flex: none; }
</style>
