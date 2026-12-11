<script setup lang="ts">
import { reactive, ref } from 'vue'
import type { Question } from '~/composables/useOmnod'

const props = defineProps<{ id: string, questions: Question[], disabled?: boolean }>()
const emit = defineEmits<{ answer: [id: string, answers: Record<string, string>] }>()

const picked = reactive<Record<number, string[]>>({})
const other = reactive<Record<number, string>>({})
const sent = ref(false)

function toggle(qi: number, label: string, multi: boolean) {
  const cur = picked[qi] ?? []
  if (multi) picked[qi] = cur.includes(label) ? cur.filter(l => l !== label) : [...cur, label]
  else picked[qi] = [label]
}

function answerFor(qi: number) {
  const text = (other[qi] ?? '').trim()
  const labels = picked[qi] ?? []
  return [...labels, ...(text ? [text] : [])].join(', ')
}

const ready = () => props.questions.length > 0 && props.questions.every((_, i) => answerFor(i))

function submit() {
  if (sent.value || props.disabled || !ready()) return
  sent.value = true
  const answers: Record<string, string> = {}
  props.questions.forEach((q, i) => { answers[q.question] = answerFor(i) })
  emit('answer', props.id, answers)
}
</script>

<template>
  <section class="card" role="group" aria-label="Question from Claude">
    <fieldset v-for="(q, qi) in questions" :key="qi" class="q" :disabled="sent">
      <legend>
        <span v-if="q.header" class="hdr">{{ q.header }}</span>
        {{ q.question }}
      </legend>
      <label v-for="o in q.options" :key="o.label" class="opt">
        <input
          :type="q.multiSelect ? 'checkbox' : 'radio'"
          :name="`${id}-${qi}`"
          :value="o.label"
          :checked="(picked[qi] ?? []).includes(o.label)"
          @change="toggle(qi, o.label, !!q.multiSelect)"
        >
        <span>{{ o.label }}<span v-if="o.description" class="desc">{{ o.description }}</span></span>
      </label>
      <label class="sr-only" :for="`${id}-${qi}-other`">Your own answer</label>
      <input
        :id="`${id}-${qi}-other`"
        v-model="other[qi]"
        class="field"
        type="text"
        placeholder="or type your own answer"
        enterkeyhint="done"
      >
    </fieldset>
    <div class="row">
      <button class="btn primary" :disabled="sent || disabled || !ready()" @click="submit">Answer</button>
    </div>
  </section>
</template>
