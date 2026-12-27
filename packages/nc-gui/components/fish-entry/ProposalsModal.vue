<script setup lang="ts">
import { fishNameKey, fishSpeciesFormProblem } from '~/utils/fishEntry'
import type { FishCatalog, FishSpeciesForm } from '~/utils/fishEntry'

export interface FishProposal {
  name: string
  rows: number
  codes: string[]
}

const props = defineProps<{
  proposals: FishProposal[]
  catalog: FishCatalog
  canManage: boolean
  approve: (name: string, form: FishSpeciesForm) => Promise<void>
  reject: (name: string) => Promise<void>
}>()
const emit = defineEmits<{ close: [] }>()

const forms = reactive<Record<string, FishSpeciesForm>>({})
const errors = reactive<Record<string, string>>({})
/** Only a message already shown is kept up to date while the fields are filled */
const checked = reactive<Record<string, boolean>>({})
const rejecting = ref('')
const isBusy = ref(false)

watchEffect(() => {
  for (const proposal of props.proposals) {
    forms[fishNameKey(proposal.name)] ??= {
      family: '',
      familyHebrew: '',
      he: '',
      fishbase: '',
      tc: '',
      habitat: '',
      schooling: '',
      diet: '',
      level: 'species',
    }
  }
})

const messageOf = (name: string) => {
  const key = fishNameKey(name)
  return (checked[key] && fishSpeciesFormProblem(forms[key], props.catalog, true)) || errors[key] || ''
}

async function run(name: string, action: () => Promise<void>) {
  if (isBusy.value) return
  isBusy.value = true
  errors[fishNameKey(name)] = ''
  try {
    await action()
    rejecting.value = ''
  } catch (error) {
    errors[fishNameKey(name)] = await extractSdkResponseErrorMsg(error as any)
  } finally {
    isBusy.value = false
  }
}

async function onApprove(name: string) {
  const key = fishNameKey(name)
  checked[key] = true
  if (fishSpeciesFormProblem(forms[key], props.catalog, true)) return
  await run(name, () => props.approve(name, forms[key]))
}
</script>

<template>
  <SurveyEntryDialog
    :title="canManage ? 'Proposed fish - approve or reject' : 'Proposed fish - waiting for approval (view only)'"
    tone="plain"
    width="42rem"
    @close="emit('close')"
  >
    <p class="text-xs text-slate-500 mb-3">
      {{
        canManage
          ? 'These names were typed during entry but are not on the species list. Fill in the species details, then Approve to add it to the list - its rows take the whole record. A species cannot join the list half-filled. Reject clears a name that is not valid from its rows (you are asked first).'
          : 'These names were typed during entry but are not on the species list. Their rows are kept, and stay out of the reports until the NMP representative approves the name - it cannot be done here.'
      }}
    </p>
    <div class="space-y-3 max-h-[28rem] overflow-y-auto">
      <div
        v-for="proposal in proposals"
        :key="fishNameKey(proposal.name)"
        class="border-1 border-amber-300 bg-amber-50 rounded p-3"
        :data-proposal="proposal.name"
      >
        <div class="flex items-center justify-between gap-2">
          <bdi class="font-mono text-sm font-semibold break-all">{{ proposal.name }}</bdi>
          <a
            :href="`https://www.fishbase.se/search.php?q=${encodeURIComponent(proposal.name)}`"
            target="_blank"
            rel="noopener noreferrer"
            class="text-xs text-sky-700 underline shrink-0"
            >look it up on FishBase</a
          >
        </div>
        <div class="text-[11px] text-slate-600 my-1">
          {{ proposal.rows }} row{{ proposal.rows === 1 ? '' : 's' }} in {{ proposal.codes.join(', ') }}
        </div>
        <template v-if="canManage && forms[fishNameKey(proposal.name)]">
          <FishEntrySpeciesForm v-model="forms[fishNameKey(proposal.name)]" :catalog="catalog" show-level>
            <button
              type="button"
              class="px-2 py-1 text-xs bg-emerald-600 text-white rounded disabled:opacity-50"
              :disabled="isBusy"
              @click="onApprove(proposal.name)"
            >
              Approve
            </button>
            <button
              type="button"
              class="px-2 py-1 text-xs bg-slate-200 rounded disabled:opacity-50"
              :disabled="isBusy"
              @click="rejecting = proposal.name"
            >
              Reject
            </button>
          </FishEntrySpeciesForm>
          <p v-if="messageOf(proposal.name)" role="alert" class="text-[11px] text-rose-600 mt-1">
            {{ messageOf(proposal.name) }}
          </p>
        </template>
      </div>
      <p v-if="!proposals.length" class="text-sm text-slate-400">Nothing waiting.</p>
    </div>
    <template #buttons>
      <button type="button" class="px-3 py-1.5 bg-slate-200 rounded text-sm" @click="emit('close')">Done</button>
    </template>

    <SurveyEntryDialog v-if="rejecting" :title="`Reject &quot;${rejecting}&quot;?`" role="alertdialog" @close="rejecting = ''">
      <p>
        The name is cleared from its rows. The count stays, and the typed name is kept in the row's note ("rejected name:
        {{ rejecting }}"), so the row then needs a fish from the list and its transect is in progress again.
      </p>
      <template #buttons>
        <button
          type="button"
          data-autofocus
          class="px-4 py-1 bg-cyan-700 text-white rounded text-sm hover:bg-cyan-800"
          @click="rejecting = ''"
        >
          Keep it waiting
        </button>
        <button
          type="button"
          class="px-3 py-1 bg-red-600 text-white rounded text-sm font-semibold hover:bg-red-700 disabled:opacity-50"
          :disabled="isBusy"
          @click="run(rejecting, () => reject(rejecting))"
        >
          Reject
        </button>
      </template>
    </SurveyEntryDialog>
  </SurveyEntryDialog>
</template>
