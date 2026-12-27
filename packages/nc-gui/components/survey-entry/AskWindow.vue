<script setup lang="ts">
import type { Question } from '~/composables/useAsk'

const props = defineProps<{ question: Question }>()
/** The typed text, true for the main button, false for everything else */
const emit = defineEmits<{ answer: [value: string | boolean] }>()

const typed = ref('')
const confirm = () => {
  if (!props.question.input) emit('answer', true)
  else if (typed.value.trim()) emit('answer', typed.value.trim())
}
</script>

<template>
  <SurveyEntryDialog :title="question.title" :tone="question.tone ?? 'plain'" role="alertdialog" @close="emit('answer', false)">
    <form id="survey-entry-ask" @submit.prevent="confirm">
      <p class="whitespace-pre-line">{{ question.text }}</p>
      <label v-if="question.input" class="block mt-3 text-xs text-slate-600"
        >{{ question.input }}
        <input
          v-model="typed"
          type="text"
          name="answer"
          data-autofocus
          autocomplete="off"
          class="block mt-1 w-full border-1 border-slate-300 rounded px-2 py-1 text-sm text-slate-800"
        />
      </label>
    </form>
    <template #buttons>
      <button
        v-if="question.cancel"
        type="button"
        :data-autofocus="question.input ? undefined : ''"
        class="px-3 py-1 border-1 border-slate-400 bg-white rounded text-sm hover:bg-slate-100"
        @click="emit('answer', false)"
      >
        {{ question.cancel }}
      </button>
      <button
        type="submit"
        form="survey-entry-ask"
        :data-autofocus="question.cancel || question.input ? undefined : ''"
        class="px-4 py-1 text-white rounded text-sm font-semibold"
        :class="question.tone === 'red' ? 'bg-red-600 hover:bg-red-700' : 'bg-[#1d4ed8] hover:bg-[#1e40af]'"
      >
        {{ question.ok ?? 'OK' }}
      </button>
    </template>
  </SurveyEntryDialog>
</template>
