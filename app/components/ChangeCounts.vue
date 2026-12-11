<script setup lang="ts">
// `+4 −1`, a status word and the live dot: shared by the change card, the Changes list and the diff.
import type { ChangedFile } from '~/composables/useOmnod'

defineProps<{ file: ChangedFile }>()
</script>

<template>
  <span class="counts" aria-hidden="true">
    <span v-if="file.status === 'added'" class="cword">new</span>
    <span v-else-if="file.status === 'deleted'" class="cword">deleted</span>
    <span v-if="file.binary" class="cword">binary</span>
    <template v-else>
      <span class="cadd">+{{ file.add }}</span>
      <span class="cdel">−{{ file.del }}</span>
    </template>
    <span v-if="file.changing" class="cdot" />
  </span>
</template>
