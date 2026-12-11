<script setup lang="ts">
import { ref } from 'vue'

const props = defineProps<{ id: string, tool: string, summary: string, disabled?: boolean }>()
const emit = defineEmits<{ allow: [id: string], deny: [id: string] }>()
const sent = ref(false)
const tap = (allow: boolean) => {
  if (sent.value || props.disabled) return
  sent.value = true
  if (allow) emit('allow', props.id)
  else emit('deny', props.id)
}
</script>

<template>
  <section class="card" role="group" :aria-label="`Permission: ${tool}`">
    <p class="what">
      Claude wants to use <strong>{{ tool }}</strong><template v-if="summary">: <code>{{ summary }}</code></template>
    </p>
    <div class="row">
      <button class="btn allow" :disabled="sent || disabled" @click="tap(true)">Allow</button>
      <button class="btn deny" :disabled="sent || disabled" @click="tap(false)">Deny</button>
    </div>
  </section>
</template>

<style scoped>
.card p { margin: 0; }
</style>
