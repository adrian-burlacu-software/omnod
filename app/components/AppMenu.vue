<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'

import { baseName, dirName } from '~/utils/changes'

type Go = 'chat' | 'projects' | 'sessions' | 'settings' | 'changes' | 'files' | 'search'
const props = defineProps<{ view: Go | 'file', files?: readonly string[], file?: string | null }>()
const emit = defineEmits<{ go: [view: Go], file: [path: string] }>()
const open = defineModel<boolean>('open', { default: false })
const opener = ref<HTMLButtonElement | null>(null)
const list = ref<HTMLUListElement | null>(null)

watch(open, async (o) => {
  if (o) {
    await nextTick()
    list.value?.querySelector<HTMLButtonElement>('button')?.focus()
  } else {
    opener.value?.focus({ preventScroll: true })
  }
})

function go(v: Go) {
  open.value = false
  emit('go', v)
}

/** E03-REQ-03: ☰ an open file shows it in the file view. */
function openFile(p: string) {
  open.value = false
  emit('file', p)
}

function onKey(e: KeyboardEvent) {
  const items = [...(list.value?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
  const i = items.indexOf(document.activeElement as HTMLButtonElement)
  if (e.key === 'Escape') { e.preventDefault(); open.value = false }
  else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length]?.focus() }
  else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length]?.focus() }
}
</script>

<template>
  <button
    ref="opener"
    class="iconbtn"
    aria-label="Menu"
    aria-haspopup="menu"
    :aria-expanded="open ? 'true' : 'false'"
    aria-controls="app-menu"
    @click="open = !open"
  >
    ☰
  </button>
  <ul v-if="open" id="app-menu" ref="list" class="menu" role="menu" aria-label="Go to" @keydown="onKey">
    <li role="none">
      <button role="menuitem" :aria-current="props.view === 'chat' ? 'true' : undefined" @click="go('chat')">
        <span>Chat</span><span aria-hidden="true">⌂</span>
      </button>
    </li>
    <li role="none">
      <button role="menuitem" :aria-current="props.view === 'files' ? 'true' : undefined" @click="go('files')">
        <span>Files</span><span aria-hidden="true">☷</span>
      </button>
    </li>
    <li v-for="f in props.files ?? []" :key="f" role="none">
      <button role="menuitem" class="menu-file" :aria-label="`Open file ${f}`" :aria-current="props.file === f ? 'true' : undefined" @click="openFile(f)">
        <span class="cfile"><span class="cname">{{ baseName(f) }}</span><span v-if="dirName(f)" class="cdir">{{ dirName(f) }}</span></span>
        <span aria-hidden="true">›</span>
      </button>
    </li>
    <!-- Open files sit right under Files, which they belong to; Search follows them. -->
    <li role="none">
      <button role="menuitem" :aria-current="props.view === 'search' ? 'true' : undefined" @click="go('search')">
        <span>Search</span><span aria-hidden="true">⌕</span>
      </button>
    </li>
    <li role="none">
      <button role="menuitem" :aria-current="props.view === 'changes' ? 'true' : undefined" @click="go('changes')">
        <span>Changes</span><span aria-hidden="true">±</span>
      </button>
    </li>
    <li role="none">
      <button role="menuitem" :aria-current="props.view === 'projects' ? 'true' : undefined" @click="go('projects')">
        <span>Projects</span><span aria-hidden="true">›</span>
      </button>
    </li>
    <li role="none">
      <button role="menuitem" :aria-current="props.view === 'sessions' ? 'true' : undefined" @click="go('sessions')">
        <span>Sessions</span><span aria-hidden="true">›</span>
      </button>
    </li>
    <li role="none">
      <button role="menuitem" :aria-current="props.view === 'settings' ? 'true' : undefined" @click="go('settings')">
        <span>Settings</span><span aria-hidden="true">⚙</span>
      </button>
    </li>
  </ul>
</template>
