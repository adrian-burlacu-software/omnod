<script setup lang="ts">
// The prompt: text, `@` attachments as chips, `/` command suggestions, and send that turns into Stop.
import { computed, nextTick, ref, watch } from 'vue'
import type { AgentCommand } from '~/composables/useOmnod'

const props = defineProps<{
  disabled: boolean
  placeholder: string
  busy: boolean
  commands: readonly AgentCommand[]
  project: string | null
  /** a prompt the server refused, to put back */
  restore?: { n: number, text: string, files: string[] } | null
}>()
const emit = defineEmits<{ send: [text: string, files: string[]], stop: [] }>()

const MAX_SUGGEST = 8
const MAX_ATTACH = 10
const text = ref('')
const files = ref<string[]>([])
const box = ref<HTMLTextAreaElement | null>(null)
const caret = ref(0)
const active = ref(0)
const dismissed = ref(false)

// Project files for `@`: fetched when first needed, again after a while or on a new project.
const projectFiles = ref<string[]>([])
const changedFiles = ref<Set<string>>(new Set())
const filesState = ref<'idle' | 'loading' | 'ready' | 'failed'>('idle')
let filesFor: string | null = null
let filesAt = 0
async function loadFiles() {
  if (!props.project) return
  if (filesState.value === 'loading') return
  if (filesFor === props.project && Date.now() - filesAt < 30000 && filesState.value === 'ready') return
  filesState.value = 'loading'
  const asked = props.project
  try {
    const r = await fetch('/api/files')
    if (!r.ok) throw new Error(String(r.status))
    const j = await r.json()
    if (asked !== props.project) { filesState.value = 'idle'; return }
    projectFiles.value = Array.isArray(j.files) ? j.files : []
    changedFiles.value = new Set(Array.isArray(j.changed) ? j.changed : [])
    filesFor = asked
    filesAt = Date.now()
    filesState.value = 'ready'
  } catch {
    filesState.value = 'failed'
  }
}
// A refused prompt comes back, unless the user has started typing something new.
watch(() => props.restore?.n, async () => {
  const r = props.restore
  if (!r || text.value.trim() || files.value.length) return
  text.value = r.text
  files.value = [...r.files]
  caret.value = r.text.length
  await nextTick()
  grow()
})
watch(() => props.project, () => { files.value = []; filesFor = null; filesState.value = 'idle' })

const base = (p: string) => p.split('/').pop() || p

/** The `@word` being typed just before the caret, if any. */
const atToken = computed(() => {
  const m = /(^|\s)@([^\s@]*)$/.exec(text.value.slice(0, caret.value))
  return m ? { start: m.index + m[1]!.length, query: m[2]! } : null
})
/** The command being typed: the text is `/word` with nothing after it yet. */
const slashQuery = computed(() => {
  const m = /^\/(\S*)$/.exec(text.value)
  return m ? m[1]! : null
})

type Suggestion = { id: string, label: string, detail: string, value: string, changed?: boolean }
const kind = computed<'file' | 'command' | null>(() => {
  if (props.disabled || dismissed.value) return null
  if (atToken.value && props.project) return 'file'
  if (slashQuery.value !== null && props.commands.length) return 'command'
  return null
})
const suggestions = computed<Suggestion[]>(() => {
  if (kind.value === 'command') {
    const q = slashQuery.value!.toLowerCase()
    const starts = props.commands.filter(c => c.name.toLowerCase().startsWith(q))
    const has = q ? props.commands.filter(c => !c.name.toLowerCase().startsWith(q) && c.name.toLowerCase().includes(q)) : []
    return [...starts, ...has].slice(0, MAX_SUGGEST).map(c => ({
      id: 'cmd-' + c.name, label: '/' + c.name, detail: [c.argumentHint, c.description].filter(Boolean).join(' · '), value: c.name,
    }))
  }
  if (kind.value === 'file') {
    const q = atToken.value!.query.toLowerCase()
    const pool = projectFiles.value.filter(p => !files.value.includes(p))
    // Stable: changed files (listed first by the server) stay ahead within each rank.
    const ranked = q
      ? [...pool.filter(p => base(p).toLowerCase().startsWith(q)), ...pool.filter(p => !base(p).toLowerCase().startsWith(q) && p.toLowerCase().includes(q))]
      : pool
    return ranked.slice(0, MAX_SUGGEST).map((p, i) => ({ id: `file-${i}`, label: base(p), detail: p, value: p, changed: changedFiles.value.has(p) }))
  }
  return []
})
const listOpen = computed(() => kind.value !== null)
const activeId = computed(() => (listOpen.value && suggestions.value[active.value] ? `sugg-${suggestions.value[active.value]!.id}` : undefined))
watch(suggestions, () => { active.value = 0 })
watch(kind, (k) => { if (k === 'file') loadFiles() })

function trackCaret() {
  caret.value = box.value?.selectionStart ?? text.value.length
}

function grow() {
  const el = box.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = el.scrollHeight + 2 + 'px'
}

function onInput() {
  dismissed.value = false
  trackCaret()
  grow()
}

async function pick(sg: Suggestion) {
  if (kind.value === 'command') {
    text.value = `/${sg.value} `
    caret.value = text.value.length
  } else if (kind.value === 'file' && atToken.value) {
    const { start } = atToken.value
    const before = text.value.slice(0, start)
    const after = text.value.slice(caret.value)
    text.value = before + after.replace(/^ /, '')
    caret.value = before.length
    if (!files.value.includes(sg.value) && files.value.length < MAX_ATTACH) files.value = [...files.value, sg.value]
  }
  await nextTick()
  box.value?.focus()
  box.value?.setSelectionRange(caret.value, caret.value)
  grow()
}

function unattach(p: string) {
  files.value = files.value.filter(f => f !== p)
  box.value?.focus()
}

async function submit() {
  const t = text.value.trim()
  // While Claude works the button is Stop; Ctrl/Cmd+Enter does not send either.
  if (!t || props.disabled || props.busy) return
  emit('send', t, [...files.value])
  text.value = ''
  files.value = []
  caret.value = 0
  await nextTick()
  grow()
}

function onKey(e: KeyboardEvent) {
  if (listOpen.value && suggestions.value.length) {
    const n = suggestions.value.length
    if (e.key === 'ArrowDown') { e.preventDefault(); active.value = (active.value + 1) % n; return }
    if (e.key === 'ArrowUp') { e.preventDefault(); active.value = (active.value - 1 + n) % n; return }
    if ((e.key === 'Enter' && !e.ctrlKey && !e.metaKey) || e.key === 'Tab') {
      const sg = suggestions.value[active.value]
      if (sg) { e.preventDefault(); pick(sg); return }
    }
  }
  if (listOpen.value && e.key === 'Escape') { e.preventDefault(); dismissed.value = true; return }
  // Phone keyboards use Enter for new lines; Ctrl or Cmd + Enter sends from a hardware keyboard.
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() }
}
</script>

<template>
  <form class="promptbar" aria-label="Ask Claude" @submit.prevent="submit">
    <div v-if="listOpen" class="suggest">
      <ul
        v-if="suggestions.length"
        id="prompt-suggest"
        class="suggest-list"
        role="listbox"
        :aria-label="kind === 'file' ? 'Project files' : 'Commands'"
      >
        <li
          v-for="(sg, i) in suggestions" :id="`sugg-${sg.id}`" :key="sg.id"
          role="option"
          :aria-selected="i === active ? 'true' : 'false'"
          class="suggest-opt"
          @pointerdown.prevent
          @click="pick(sg)"
        >
          <span class="sg-label">{{ sg.label }}<span v-if="sg.changed" class="sg-changed"> · changed</span></span>
          <span v-if="sg.detail" class="sg-detail">{{ sg.detail }}</span>
        </li>
      </ul>
      <p v-else class="suggest-empty" role="status">
        {{ kind === 'file' ? (filesState === 'loading' ? 'Loading files…' : filesState === 'failed' ? 'The file list could not be loaded.' : 'No matching files') : 'No matching commands' }}
      </p>
    </div>
    <ul v-if="files.length" class="chips" aria-label="Attached files">
      <li v-for="f in files" :key="f">
        <button type="button" class="chip" :aria-label="`Remove attachment ${f}`" :title="f" @click="unattach(f)">
          <span aria-hidden="true">📎</span> {{ base(f) }} <span aria-hidden="true">✕</span>
        </button>
      </li>
    </ul>
    <div class="prompt-row">
      <label for="prompt" class="sr-only">Message to Claude. Type @ to attach a project file, / for commands.</label>
      <textarea
        id="prompt"
        ref="box"
        v-model="text"
        rows="1"
        :placeholder="placeholder"
        :disabled="disabled"
        enterkeyhint="enter"
        autocapitalize="sentences"
        aria-autocomplete="list"
        :aria-expanded="listOpen && suggestions.length ? 'true' : 'false'"
        :aria-controls="listOpen && suggestions.length ? 'prompt-suggest' : undefined"
        :aria-activedescendant="activeId"
        @input="onInput"
        @keydown="onKey"
        @keyup="trackCaret"
        @click="trackCaret"
      />
      <button v-if="busy" class="send stop" type="button" :disabled="disabled" aria-label="Stop" @click="emit('stop')">
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="5" y="5" width="14" height="14" fill="currentColor" /></svg>
      </button>
      <button v-else class="send" type="submit" :disabled="disabled || !text.trim()" aria-label="Send">
        <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
      </button>
    </div>
  </form>
</template>
