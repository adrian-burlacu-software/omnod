<script setup lang="ts">
const props = defineProps<{ project: string | null, working: boolean, waiting: boolean, view: 'chat' | 'projects' | 'settings' }>()
const emit = defineEmits<{ go: [view: 'chat' | 'projects' | 'settings'] }>()
const menuOpen = defineModel<boolean>('menuOpen', { default: false })
</script>

<template>
  <header class="header">
    <AgentIcon :working="props.working" :waiting="props.waiting" />
    <span class="proj">{{ props.project ?? 'No project' }}</span>
    <AppMenu v-model:open="menuOpen" :view="props.view" @go="v => emit('go', v)" />
  </header>
</template>
