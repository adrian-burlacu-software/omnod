<script setup lang="ts">
// The Search sheet (story 3.2, E03-REQ-05), from the left like Files: the project's text, searched
// when the user presses the keyboard's search key. Two small toggles under the box: `.*` Pattern
// (a regular expression) and `Aa` Match case, both off at first and kept on the phone. Results are
// grouped by file: a file row (name, folder, count) folds its lines away and back; tapping a line
// opens the file there; Collapse all and Expand all sit at the row's right end while there are
// results. The text and results stay while the sheet is closed. Reading only.
import { computed, nextTick, onMounted, ref } from 'vue'
import { useOmnod, type Find, type SearchHit } from '~/composables/useOmnod'
import { baseName, dirName } from '~/utils/changes'
import { groupHits, markParts } from '~/utils/find'
import { usePinch } from '~/composables/usePinch'

const props = defineProps<{ find: Readonly<Find>, project: string | null }>()
const emit = defineEmits<{ open: [path: string, line: number], close: [] }>()
const omnod = useOmnod()
const title = ref<HTMLElement | null>(null)
const sheet = ref<HTMLElement | null>(null)
// Pinch the list's text to size it (Files, Search, Changes, Sessions and Projects share the size).
usePinch(sheet, 'lists', { anchor: 'li, p' })
/** The last search could not be sent (no connection). */
const notSent = ref(false)

/** The results belong to the text in the box and its toggles (an edited text waits for the search key). */
const textFor = computed(() => {
  const t = props.find.text
  return t && t.q === props.find.query && t.regex === props.find.regex && t.matchCase === props.find.matchCase ? t : null
})
const groups = computed(() => (textFor.value ? groupHits(textFor.value.hits) : []))
const searching = computed(() => props.find.searching !== null && props.find.searching === props.find.query)

function run() {
  const q = props.find.query
  if (!q.trim()) { omnod.searchText(''); return }
  notSent.value = !omnod.searchText(q)
}
function onInput(e: Event) {
  notSent.value = false
  omnod.setFindQuery((e.target as HTMLInputElement).value)
}
/** The keyboard's search key (Enter). */
function onEnter(e: KeyboardEvent) {
  if (e.isComposing) return
  e.preventDefault()
  run()
}
/** A toggle; results already shown for this text are searched again with it. */
function toggle(k: 'regex' | 'matchCase') {
  const t = props.find.text
  const shown = (t && t.q === props.find.query) || props.find.searching === props.find.query
  omnod.setFindOption(k, !props.find[k])
  if (shown && props.find.query.trim()) run()
}
function clear() {
  notSent.value = false
  omnod.setFindQuery('')
  omnod.searchText('')
}
const hitWords = (h: SearchHit) => `line ${h.line}: ${h.text}`
const count = (n: number) => `${n} ${n === 1 ? 'match' : 'matches'}`

onMounted(() => {
  // Focus moves into the opened sheet.
  nextTick(() => title.value?.focus({ preventScroll: true }))
})
</script>

<template>
  <div class="scrim" aria-hidden="true" @click="emit('close')" />
  <aside id="search-sheet" ref="sheet" class="sheet left list-zoom" role="dialog" aria-labelledby="search-title" @keydown.esc="emit('close')">
    <div class="sheet-head">
      <h1 id="search-title" ref="title" tabindex="-1">Search</h1>
      <button class="iconbtn" aria-label="Close Search" @click="emit('close')">✕</button>
    </div>
    <p v-if="!project" class="status-line wait">Pick a project first.</p>
    <template v-else>
      <div class="find-row" role="search">
        <input
          class="field find-field"
          type="search"
          enterkeyhint="search"
          autocomplete="off"
          autocapitalize="off"
          spellcheck="false"
          aria-label="Search the project's text"
          placeholder="Search text"
          :value="find.query"
          @input="onInput"
          @keydown.enter="onEnter"
        >
        <button v-if="find.query" class="iconbtn" aria-label="Clear search" @click="clear">✕</button>
      </div>
      <div class="find-opts" role="group" aria-label="Search options">
        <button class="find-opt" :aria-pressed="find.regex ? 'true' : 'false'" aria-label="Pattern" title="Pattern" @click="toggle('regex')">.*</button>
        <button class="find-opt" :aria-pressed="find.matchCase ? 'true' : 'false'" aria-label="Match case" title="Match case" @click="toggle('matchCase')">Aa</button>
        <template v-if="groups.length">
          <button class="find-opt find-opt-end" aria-label="Collapse all" title="Collapse all" @click="omnod.foldAll(groups.map(g => g.path))">⊟</button>
          <button class="find-opt" aria-label="Expand all" title="Expand all" @click="omnod.foldAll(null)">⊞</button>
        </template>
      </div>
      <p v-if="searching" class="status-line wait" role="status">Searching…</p>
      <p v-else-if="notSent" class="status-line bad" role="alert">Not connected.</p>
      <p v-else-if="textFor?.invalid" class="status-line bad" role="alert">Not a valid pattern</p>
      <p v-else-if="textFor?.failed" class="status-line bad" role="alert">Search failed</p>
      <template v-else-if="textFor">
        <p v-if="textFor.stopped" class="status-line wait">Search stopped early</p>
        <p v-if="textFor.capped" class="status-line wait">Showing the first {{ textFor.hits.length }}</p>
        <p v-if="!textFor.hits.length" class="status-line wait">No lines match</p>
        <ul v-else class="plist find-groups" aria-label="Matching lines by file">
          <li v-for="g in groups" :key="g.path">
            <button
              class="find-file"
              :aria-label="`${g.path}, ${count(g.hits.length)}`"
              :aria-expanded="find.folded[g.path] ? 'false' : 'true'"
              @click="omnod.toggleFold(g.path)"
            >
              <span class="ftree-icon" aria-hidden="true">{{ find.folded[g.path] ? '▸' : '▾' }}</span>
              <span class="find-file-name">
                <span class="cname">{{ baseName(g.path) }}</span>
                <span v-if="dirName(g.path)" class="cdir">{{ dirName(g.path) }}</span>
              </span>
              <span class="find-count" aria-hidden="true">{{ g.hits.length }}</span>
            </button>
            <ul v-if="!find.folded[g.path]" class="find-lines" :aria-label="`Lines in ${baseName(g.path)}`">
              <li v-for="h in g.hits" :key="h.line">
                <button class="find-hit" :aria-label="hitWords(h)" @click="emit('open', h.path, h.line)">
                  <span class="find-line" aria-hidden="true">{{ h.line }}</span>
                  <code class="find-text"><template v-for="(part, i) in markParts(h.text, textFor.q, textFor)" :key="i"><mark v-if="part.hit">{{ part.text }}</mark><template v-else>{{ part.text }}</template></template></code>
                </button>
              </li>
            </ul>
          </li>
        </ul>
      </template>
    </template>
  </aside>
</template>
