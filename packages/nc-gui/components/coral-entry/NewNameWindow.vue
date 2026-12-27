<script setup lang="ts">
import { CORAL_CATEGORIES } from '~/utils/coralNames'
import type { CoralSurvey } from '~/utils/coralNames'

const props = defineProps<{ typed: string; category: string; survey: CoralSurvey; canDecide: boolean; error: string }>()
const emit = defineEmits<{ back: []; propose: [category: string] }>()

const chosen = ref(props.category)
const isMissing = ref(false)
const categories = CORAL_CATEGORIES[props.survey].filter((entry) => props.survey === 'coral' || entry !== 'Substrate')

function propose() {
  isMissing.value = !chosen.value
  if (chosen.value) emit('propose', chosen.value)
}
</script>

<template>
  <!-- the window itself has the focus, never a button: a key typed ahead cannot press one, and Enter goes back -->
  <SurveyEntryDialog
    :title="`&quot;${typed}&quot; is not on the list`"
    tone="amber"
    width="480px"
    role="alertdialog"
    data-testid="new-name"
    @close="emit('back')"
    @keydown.enter.self.prevent="emit('back')"
  >
    <p class="mb-3">
      If it is a typing mistake, go back and pick the name from the list. If the list does not have this name yet, propose it: it
      is kept on this row as waiting for approval, and
      {{ canDecide ? 'you decide it in Species proposals (top right).' : 'the NMP representative / specialist decides it.' }}
    </p>
    <label class="block text-xs font-semibold text-slate-600"
      >Category of the new name
      <select
        v-model="chosen"
        name="category"
        class="block mt-1 w-full border-1 border-slate-300 rounded px-2 py-1 text-sm font-normal"
        @change="isMissing = false"
      >
        <option value="">- pick -</option>
        <option v-for="entry in categories" :key="entry">{{ entry }}</option>
      </select>
    </label>
    <div v-if="isMissing || error" class="mt-2 text-red-700 font-semibold" role="alert">
      {{ isMissing ? 'Choose the category first.' : error }}
    </div>
    <template #buttons>
      <button
        type="button"
        class="px-4 py-1.5 bg-[#1d4ed8] text-white rounded text-sm font-semibold hover:bg-[#1e40af]"
        @click="emit('back')"
      >
        Go back to the row
      </button>
      <button
        type="button"
        class="px-3 py-1.5 border-1 border-slate-400 bg-white text-slate-800 rounded text-sm font-semibold hover:bg-slate-100"
        @click="propose"
      >
        Propose the new name
      </button>
    </template>
  </SurveyEntryDialog>
</template>
