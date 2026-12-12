<script setup lang="ts">
// The Changes sheet (Q1b): every file whose working copy differs from git's staged copy, live.
// Tapping one opens its diff full width. Accept and Reject come with story 2.2.
import { nextTick, onMounted, ref } from 'vue'
import type { Changes } from '~/composables/useOmnod'
import { baseName, changeWords, dirName } from '~/utils/changes'
import { usePinch } from '~/composables/usePinch'

defineProps<{ changes: Changes | null, project: string | null }>()
const emit = defineEmits<{ open: [path: string], close: [] }>()
const title = ref<HTMLElement | null>(null)
const sheet = ref<HTMLElement | null>(null)
// Pinch the list's text to size it (Files, Search, Changes, Sessions and Projects share the size).
usePinch(sheet, 'lists', { anchor: 'li, p' })

// Focus moves into the opened sheet.
onMounted(() => nextTick(() => title.value?.focus({ preventScroll: true })))
</script>

<template>
  <div class="scrim" aria-hidden="true" @click="emit('close')" />
  <aside id="changes-sheet" ref="sheet" class="sheet list-zoom" role="dialog" aria-labelledby="changes-title" @keydown.esc="emit('close')">
    <div class="sheet-head">
      <h1 id="changes-title" ref="title" tabindex="-1">
        Changes<span v-if="changes?.files.length" class="sheet-count"> {{ changes.files.length }}</span>
      </h1>
      <button class="iconbtn" aria-label="Close Changes" @click="emit('close')">✕</button>
    </div>
    <p v-if="!project" class="status-line wait">Pick a project first.</p>
    <p v-else-if="!changes" class="status-line wait">Looking for changes…</p>
    <p v-else-if="!changes.repo" class="status-line wait">Not a git repository</p>
    <p v-else-if="changes.tooMany" class="status-line wait">
      Too many changes to list. A <code>.gitignore</code> for build folders such as node_modules helps.
    </p>
    <p v-else-if="!changes.files.length" class="status-line wait">No changes since the last review</p>
    <ul v-else class="plist clist" aria-label="Changed files">
      <li v-for="f in changes.files" :key="f.path">
        <button :aria-label="`${f.path}: ${changeWords(f)}${f.yours ? ', your edit' : ''}. Open diff`" @click="emit('open', f.path)">
          <span class="cfile">
            <span class="cname">{{ baseName(f.path) }}</span>
            <span v-if="dirName(f.path)" class="cdir">{{ dirName(f.path) }}</span>
          </span>
          <span v-if="f.yours" class="cyours">yours</span>
          <ChangeCounts :file="f" />
        </button>
      </li>
    </ul>
  </aside>
</template>

<style scoped>
.cyours { flex: none; margin-left: auto; padding: 0 var(--s1); border: 1px solid var(--border-frame); border-radius: var(--r-sm); color: var(--ink-secondary); font: calc(0.75 * var(--lu, 1rem))/1.4 var(--font-mono); }
</style>
