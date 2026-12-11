<script setup lang="ts">
import { nextTick, ref } from 'vue'

const props = defineProps<{ disabled: boolean, placeholder: string }>()
const emit = defineEmits<{ send: [text: string] }>()
const text = ref('')
const box = ref<HTMLTextAreaElement | null>(null)

function grow() {
  const el = box.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = el.scrollHeight + 2 + 'px'
}

async function submit() {
  const t = text.value.trim()
  if (!t || props.disabled) return
  emit('send', t)
  text.value = ''
  await nextTick()
  grow()
}

function onKey(e: KeyboardEvent) {
  // Phone keyboards use Enter for new lines; Ctrl or Cmd + Enter sends from a hardware keyboard.
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); submit() }
}
</script>

<template>
  <form class="promptbar" aria-label="Ask Claude" @submit.prevent="submit">
    <label for="prompt" class="sr-only">Message to Claude</label>
    <textarea
      id="prompt"
      ref="box"
      v-model="text"
      rows="1"
      :placeholder="placeholder"
      :disabled="disabled"
      enterkeyhint="enter"
      autocapitalize="sentences"
      @input="grow"
      @keydown="onKey"
    />
    <button class="send" type="submit" :disabled="disabled || !text.trim()" aria-label="Send">
      <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
    </button>
  </form>
</template>
