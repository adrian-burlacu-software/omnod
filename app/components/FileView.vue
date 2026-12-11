<script setup lang="ts">
// One project file, full width over chat (E03-REQ-02): read-only CodeMirror with the diff's theme
// and languages (utils/editor.ts), wrapped lines and no sideways scrolling. The server resends the
// file when it changes; an update is applied as edits, so the reader keeps their place. Tabs for
// every open file and ‹ back sit on top (E03-REQ-03). Never edits or saves (story 3.3 does).
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { OpenFile } from '~/composables/useOmnod'
import { codeLanguage, normText, readOnlyCode, textEdits } from '~/utils/editor'

const props = defineProps<{ path: string, file: OpenFile | null, files: readonly string[] }>()
const emit = defineEmits<{ back: [], select: [path: string], close: [path: string] }>()
const host = ref<HTMLElement | null>(null)
const backBtn = ref<HTMLButtonElement | null>(null)
let view: EditorView | null = null
const lang = new Compartment()
let langFor = ''

async function render() {
  const f = props.file
  if (!f || f.path !== props.path || f.text === null || !host.value) {
    if (f && f.path === props.path && f.text === null) destroy()
    return
  }
  const text = normText(f.text)
  if (!view) {
    view = new EditorView({
      parent: host.value,
      state: EditorState.create({ doc: text, extensions: [...readOnlyCode(props.path), lang.of([])] }),
    })
    const path = props.path
    langFor = path
    const ext = await codeLanguage(path)
    if (view && langFor === path) view.dispatch({ effects: lang.reconfigure(ext) })
    return
  }
  // The agent changed the file: edits in place, so the scroll position stays.
  const changes = textEdits(view.state.doc.toString(), text)
  if (changes) view.dispatch({ changes })
}

function destroy() {
  view?.destroy()
  view = null
  langFor = ''
}

watch(() => props.path, () => destroy())
watch(() => props.file, () => { void nextTick(render) })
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
      <FileTabs :files="files" :current="path" @select="p => emit('select', p)" @close="p => emit('close', p)" />
    </div>
    <p v-if="!file || file.path !== path" class="status-line wait diff-note">Loading…</p>
    <p v-else-if="file.deleted" class="status-line wait diff-note">This file was deleted</p>
    <p v-else-if="file.note" class="status-line wait diff-note">{{ file.note }}</p>
    <p v-else-if="file.binary" class="status-line wait diff-note">Binary or too large to show</p>
    <div v-show="file && file.path === path && file.text !== null" ref="host" class="diff-body" />
  </section>
</template>
