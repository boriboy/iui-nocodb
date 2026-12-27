<script setup lang="ts">
import type { LagoonEntry } from '~/composables/useLagoonEntry'

/** Who recorded each quadrat of the open survey, to check it or to correct it for several quadrats in a row */
const props = defineProps<{ entry: LagoonEntry }>()
const emit = defineEmits<{ close: [] }>()

const { names, survey, quadrats } = props.entry
const error = ref('')
const list = computed(() => Object.values(quadrats.value).sort((a, b) => a.x - b.x || a.y - b.y))
const choices = (id: number | null) => names.samplers.value.filter((sampler) => sampler.offered || sampler.id === id)

async function setSampler(quadrat: (typeof list.value)[number], event: Event) {
  const box = event.target as HTMLSelectElement
  error.value = ''
  try {
    await props.entry.setQuadratSampler(quadrat, Number(box.value) || null)
  } catch (failure: any) {
    box.value = String(quadrat.samplerId ?? '')
    error.value = await extractSdkResponseErrorMsg(failure)
  }
}
</script>

<template>
  <SurveyEntryDialog
    :title="`Survey ${survey?.date} - who recorded each quadrat`"
    tone="teal"
    width="520px"
    @close="emit('close')"
  >
    <p v-if="error" class="mb-2 text-red-700 font-semibold" role="alert">{{ error }}</p>
    <p v-if="!list.length" class="text-slate-400 italic py-4 text-center">No quadrats yet.</p>
    <div v-else class="max-h-[60vh] overflow-y-auto">
      <table class="w-full text-xs">
        <thead>
          <tr class="text-left text-slate-500 border-b border-slate-200">
            <th class="px-2 py-1">X</th>
            <th class="px-2 py-1">Y</th>
            <th class="px-2 py-1">Date</th>
            <th class="px-2 py-1">Sampler</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="quadrat in list" :key="quadrat.id!" class="border-b border-slate-100">
            <td class="px-2 py-1 font-mono">{{ quadrat.x }}</td>
            <td class="px-2 py-1 font-mono">{{ quadrat.y }}</td>
            <td class="px-2 py-1 font-mono">{{ quadrat.date }}</td>
            <td class="px-2 py-1">
              <select
                :value="quadrat.samplerId ?? ''"
                class="w-full border-1 border-slate-300 rounded pl-2 pr-6 py-0.5 text-xs"
                @change="setSampler(quadrat, $event)"
              >
                <option value="">- pick -</option>
                <option v-for="sampler in choices(quadrat.samplerId)" :key="sampler.id" :value="sampler.id">
                  {{ sampler.name }}
                </option>
              </select>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <template #buttons>
      <button type="button" class="px-4 py-1 bg-teal-700 text-white rounded text-sm hover:bg-teal-800" @click="emit('close')">
        Done
      </button>
    </template>
  </SurveyEntryDialog>
</template>
