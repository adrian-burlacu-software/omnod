<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useTextScale } from '~/composables/useTextScale'
import { useCodeView } from '~/composables/useCodeView'
import { SCALE_MAX, SCALE_MIN, scalePercent } from '~/utils/textScale'

const awake = useKeepAwake()
const full = useFullscreen()
const app = useInstall()
// One row per text size (the user, 2026-12-12); Settings itself never zooms.
const sizes = [
  { id: 'chat', label: 'Chat text size', what: 'chat text', hint: 'Or pinch the chat with two fingers.', zoom: useTextScale('chat') },
  { id: 'code', label: 'Code text size', what: 'code text', hint: 'The file view and the diff. Or pinch the code.', zoom: useTextScale('code') },
  { id: 'lists', label: 'Lists text size', what: 'list text', hint: 'Files, Search, Changes, Sessions and Projects. Or pinch a list.', zoom: useTextScale('lists') },
] as const
const code = useCodeView()
const showHow = ref(false)

// What this browser reports about installing, so a missing offer can be explained.
const checks = ref<{ name: string, ok: boolean }[]>([])
async function runChecks() {
  const secure = window.isSecureContext
  const sw = 'serviceWorker' in navigator
  let reg: ServiceWorkerRegistration | undefined
  try { reg = sw ? await navigator.serviceWorker.getRegistration() : undefined } catch { reg = undefined }
  const worker = reg?.active ?? reg?.waiting ?? reg?.installing
  let manifest = false
  try { manifest = (await fetch('/manifest.webmanifest', { cache: 'no-store' })).ok } catch { manifest = false }
  checks.value = [
    { name: 'secure page', ok: secure },
    { name: `service worker registered${app.state.swError ? ': ' + app.state.swError : ''}`, ok: !!reg },
    { name: `service worker state: ${worker?.state ?? 'none'}`, ok: worker?.state === 'activated' },
    { name: 'service worker in control', ok: sw && !!navigator.serviceWorker.controller },
    { name: 'manifest loads', ok: manifest },
    { name: 'browser offered install', ok: app.state.canPrompt },
  ]
}
onMounted(() => {
  runChecks()
  if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('controllerchange', runChecks)
  setTimeout(runChecks, 3000)
})

async function addToHome() {
  if (!(await app.install())) showHow.value = true
}
</script>

<template>
  <section class="picker settings" aria-labelledby="settings-title">
    <h1 id="settings-title">Settings</h1>
    <div v-for="z in sizes" :key="z.id" class="setting" role="group" :aria-labelledby="`${z.id}-size-label`">
      <span>
        <span :id="`${z.id}-size-label`">{{ z.label }}</span>
        <span class="desc">
          <output aria-live="polite">{{ scalePercent(z.zoom.state.scale) }}</output>. {{ z.hint }}
        </span>
      </span>
      <span class="size-btns">
        <button class="btn" :aria-label="`Smaller ${z.what}`" :disabled="z.zoom.state.scale <= SCALE_MIN" @click="z.zoom.smaller()">A−</button>
        <button class="btn" :aria-label="`Larger ${z.what}`" :disabled="z.zoom.state.scale >= SCALE_MAX" @click="z.zoom.bigger()">A+</button>
        <button class="btn" :aria-label="`Reset ${z.what} size`" :disabled="z.zoom.state.scale === 1" @click="z.zoom.reset()">Reset</button>
      </span>
    </div>
    <label class="setting">
      <span>
        Full screen
        <span class="desc">
          <template v-if="!full.state.supported">This browser can't go full screen.</template>
          <template v-else>Hides the browser's bars. Back leaves it; the next tap brings it back.</template>
        </span>
      </span>
      <input
        type="checkbox"
        role="switch"
        :checked="full.state.on"
        :aria-checked="full.state.on ? 'true' : 'false'"
        :disabled="!full.state.supported"
        @change="full.set(($event.target as HTMLInputElement).checked)"
      >
    </label>
    <label class="setting">
      <span>
        Keep screen on
        <span class="desc">
          <template v-if="!awake.state.supported">This browser can't keep the screen on.</template>
          <template v-else>While Omnod is open.</template>
        </span>
      </span>
      <input
        type="checkbox"
        role="switch"
        :checked="awake.state.on"
        :aria-checked="awake.state.on ? 'true' : 'false'"
        :disabled="!awake.state.supported"
        @change="awake.set(($event.target as HTMLInputElement).checked)"
      >
    </label>
    <div class="setting-group" role="group" aria-labelledby="code-group-label">
      <h2 id="code-group-label" class="group-label">Code</h2>
      <label class="setting">
        <span>
          Wrap lines
          <span class="desc">In the file view and the diff. Off: long lines scroll sideways.</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          :checked="code.state.wrap"
          :aria-checked="code.state.wrap ? 'true' : 'false'"
          @change="code.setWrap(($event.target as HTMLInputElement).checked)"
        >
      </label>
      <label class="setting">
        <span>
          Line numbers
          <span class="desc">In the file view and the diff.</span>
        </span>
        <input
          type="checkbox"
          role="switch"
          :checked="code.state.numbers"
          :aria-checked="code.state.numbers ? 'true' : 'false'"
          @change="code.setNumbers(($event.target as HTMLInputElement).checked)"
        >
      </label>
    </div>
    <div class="setting">
      <span>
        Home screen
        <span class="desc">
          <template v-if="app.state.installed">Omnod is on your home screen.</template>
          <template v-else-if="showHow">Your browser didn't offer to install it. Open its ⋮ menu and choose Install app or Add to Home screen.</template>
          <template v-else>Open Omnod as its own full-screen app.</template>
        </span>
      </span>
      <button v-if="!app.state.installed" class="btn primary add" aria-label="Add Omnod to the home screen" @click="addToHome">Add</button>
    </div>
    <details v-if="!app.state.installed && checks.length" class="checks">
      <summary>Install check</summary>
      <ul>
        <li v-for="c in checks" :key="c.name">{{ c.ok ? '✓' : '✗' }} {{ c.name }}</li>
      </ul>
    </details>
  </section>
</template>

<style scoped>
.setting {
  display: flex; align-items: center; justify-content: space-between; gap: var(--s3);
  min-height: var(--touch); padding: var(--s2) var(--s3);
  border: 1px solid var(--border-frame); border-radius: var(--r-md);
  background: var(--surface-raised); color: var(--ink-strong);
}
.setting-group { display: flex; flex-direction: column; gap: var(--s3); }
.group-label { margin: var(--s2) 0 0; color: var(--ink-secondary); font: 0.8125rem/1.3 var(--font-mono); font-weight: normal; }
.desc { display: block; color: var(--ink-secondary); font-size: 0.875rem; }
.checks { color: var(--ink-secondary); font: 0.8125rem/1.5 var(--font-mono); }
.checks summary { min-height: var(--touch); display: flex; align-items: center; color: var(--ink-primary); }
.checks ul { margin: 0; padding-left: var(--s3); list-style: none; }
.size-btns { display: flex; gap: var(--s1); flex: none; }
.size-btns .btn { flex: none; min-width: var(--touch); padding: 0 var(--s2); }
.setting:has(.size-btns) { flex-wrap: wrap; }
.add { flex: none; padding: 0 var(--s4); }
input[type="checkbox"] { width: 28px; height: 28px; accent-color: var(--accent); flex: none; }
</style>
