<script setup lang="ts">
defineProps<{ title: string, detail: string, canRestart: boolean }>()
const emit = defineEmits<{ restart: [] }>()
</script>

<template>
  <section class="card error" role="group" :aria-label="title">
    <h2>{{ title }}</h2>
    <p v-if="detail" class="detail">{{ detail }}</p>
    <div v-if="canRestart" class="row">
      <button class="btn again" @click="emit('restart')">Start again</button>
    </div>
  </section>
</template>

<style scoped>
.card p { margin: 0; }
</style>
