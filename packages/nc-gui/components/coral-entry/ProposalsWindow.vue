<script setup lang="ts">
import type { CoralNames, CoralProposal } from '~/composables/useCoralNames'
import type { useAsk } from '~/composables/useAsk'
import { CORAL_CATEGORIES, nameOptions, oldNameHint, speciesOf } from '~/utils/coralNames'
import type { CoralName, CoralSpecies } from '~/utils/coralNames'

/** `beforeDeciding`: what is open is saved first, so a decision reaches its rows too */
const props = defineProps<{ names: CoralNames; ask: ReturnType<typeof useAsk>['ask']; beforeDeciding: () => Promise<void> }>()
const emit = defineEmits<{ close: []; decided: [] }>()

const { catalog, survey, canDecide } = props.names
const proposals = ref<CoralProposal[] | null>(null)
const busy = ref(false)
const error = ref('')
const categoryOf = reactive<Record<string, string>>({})
const mergeInto = reactive<Record<string, string>>({})

const idOf = (proposal: CoralProposal) =>
  proposal.kind === 'name' ? `name ${proposal.name.id}` : `species ${proposal.species.id}`
const titleOf = (proposal: CoralProposal) =>
  proposal.kind === 'name' ? proposal.name.name : `${proposal.genus} ${proposal.species.name}`
const countOf = ({ rows }: CoralProposal) => rows.coral + rows.lagoon
function rowsText({ rows }: CoralProposal) {
  const parts = [
    rows.coral && `${rows.coral} row${rows.coral === 1 ? '' : 's'} in coral transects`,
    rows.lagoon && `${rows.lagoon} observation${rows.lagoon === 1 ? '' : 's'} in lagoon quadrats`,
  ].filter(Boolean)
  return parts.length ? parts.join(', ') : 'no row uses it now - it was deleted or changed'
}

// a name can be moved to any category of the corals: the two surveys share the list
const categories = CORAL_CATEGORIES.coral
const mergeNames = computed(() =>
  categories
    .map((category) => ({
      category,
      names: nameOptions(catalog.value, category, 'coral').filter(
        (option) =>
          !oldNameHint(option.value) && catalog.value.names.some((name) => name.name === option.value && !name.isPending),
      ),
    }))
    .filter((group) => group.names.length),
)

async function refresh() {
  try {
    proposals.value = await props.names.loadProposals()
    for (const proposal of proposals.value) if (proposal.kind === 'name') categoryOf[idOf(proposal)] ??= proposal.name.category
  } catch (failure: any) {
    error.value = await extractSdkResponseErrorMsg(failure)
  }
}

async function decide(title: string, text: string, ok: string, decision: () => Promise<void>) {
  if (busy.value || !(await props.ask({ title, text, ok, cancel: 'Keep it waiting' }))) return
  busy.value = true
  error.value = ''
  try {
    await props.beforeDeciding()
    await decision()
    emit('decided')
  } catch (failure: any) {
    error.value = await extractSdkResponseErrorMsg(failure)
  } finally {
    await refresh()
    busy.value = false
  }
}

function approve(proposal: CoralProposal) {
  const title = titleOf(proposal)
  const category = categoryOf[idOf(proposal)]
  if (proposal.kind === 'name' && !category) {
    error.value = 'Choose the category first.'
    return
  }
  return decide(
    `Approve "${title}"${proposal.kind === 'name' ? ` as a new name in ${category}` : ' as a new species'}?`,
    `It joins the list, and its ${countOf(
      proposal,
    )} row(s) are settled.\n\nIf it is a typing mistake of a name on the list, use Merge instead.`,
    'Approve',
    () => props.names.approve(proposal, category),
  )
}

function merge(proposal: CoralProposal) {
  const chosen = mergeInto[idOf(proposal)]
  if (!chosen) {
    error.value = 'Pick a name on the list to merge into first.'
    return
  }
  const into: CoralName | CoralSpecies =
    proposal.kind === 'name'
      ? catalog.value.names.find((name) => `${name.category}|${name.name}` === chosen)!
      : speciesOf(catalog.value, proposal.species.typeId).find((entry) => entry.name === chosen)!
  const target =
    proposal.kind === 'name' ? `"${into.name}" (${(into as CoralName).category})` : `"${proposal.genus} ${into.name}"`
  return decide(
    `Merge "${titleOf(proposal)}" into ${target}?`,
    `Its ${countOf(proposal)} row(s) take the name that is on the list.`,
    'Merge',
    () => props.names.merge(proposal, into),
  )
}

const reject = (proposal: CoralProposal) =>
  decide(
    `Reject "${titleOf(proposal)}"?`,
    proposal.kind === 'name'
      ? `The name is cleared from its ${countOf(
          proposal,
        )} row(s): they are then not complete, and a coral transect that has one is open again. The rejected name is kept in each row's remark.`
      : `The species is cleared from its ${countOf(proposal)} row(s), which stay as ${
          proposal.genus
        } (genus only). The rejected name is kept in each row's remark.`,
    'Reject',
    () => props.names.reject(proposal),
  )

onMounted(refresh)
</script>

<template>
  <SurveyEntryDialog
    :title="canDecide ? 'Species proposals - approve, merge or reject' : 'Species proposals (view only)'"
    :tone="survey === 'coral' ? 'blue' : 'teal'"
    width="720px"
    @close="emit('close')"
  >
    <p class="text-xs text-slate-500 mb-3">
      Names and species that divers proposed but that are not on the official list yet.
      {{
        canDecide
          ? 'Approve adds the name to the list and settles its rows; Merge moves the rows to a name that is on the list (a typing mistake); Reject clears the name from the rows (it is kept in their remark).'
          : 'They wait for the NMP representative / specialist to approve, merge or reject them; until then their rows are marked as waiting.'
      }}
    </p>
    <p v-if="error" class="mb-2 text-red-700 font-semibold" role="alert">{{ error }}</p>
    <div v-if="!proposals" class="text-slate-500 italic py-6 text-center">Loading...</div>
    <div v-else-if="!proposals.length" class="text-slate-400 italic py-6 text-center">No names or species are waiting.</div>
    <div v-else class="max-h-[28rem] overflow-y-auto">
      <div
        v-for="proposal in proposals"
        :key="idOf(proposal)"
        class="border-1 border-slate-200 rounded-lg p-3 mb-2"
        :data-proposal="titleOf(proposal)"
      >
        <div>
          <span class="inline-block text-[10px] font-semibold bg-amber-100 text-amber-800 rounded px-1.5 py-0.5 mr-1">
            {{ proposal.kind === 'name' ? 'New name' : `New species of ${proposal.genus}` }}
          </span>
          <bdi class="font-semibold">{{ proposal.kind === 'name' ? proposal.name.name : proposal.species.name }}</bdi>
          <span v-if="proposal.kind === 'name' && !canDecide" class="ml-1 text-slate-600">{{ proposal.name.category }}</span>
          <span class="ml-2 text-xs text-slate-500">{{ rowsText(proposal) }}</span>
        </div>
        <div v-if="canDecide" class="mt-2 flex flex-wrap items-center gap-2 text-xs">
          <label v-if="proposal.kind === 'name'" class="inline-flex items-center gap-1"
            >Category:
            <select v-model="categoryOf[idOf(proposal)]" class="border-1 border-slate-300 rounded pl-1 pr-6 py-0.5 text-xs">
              <option v-for="category in categories" :key="category">{{ category }}</option>
            </select>
          </label>
          <button
            type="button"
            class="px-2 py-1 rounded bg-green-600 text-white font-semibold hover:bg-green-700 disabled:opacity-50"
            :disabled="busy"
            @click="approve(proposal)"
          >
            Approve (add to list)
          </button>
          <label class="inline-flex items-center gap-1"
            >Merge to:
            <select
              v-model="mergeInto[idOf(proposal)]"
              class="border-1 border-slate-300 rounded pl-1 pr-6 py-0.5 text-xs max-w-40"
            >
              <option :value="undefined">- pick existing -</option>
              <template v-if="proposal.kind === 'name'">
                <optgroup v-for="group in mergeNames" :key="group.category" :label="group.category">
                  <option v-for="option in group.names" :key="option.value" :value="`${group.category}|${option.value}`">
                    {{ option.value }}
                  </option>
                </optgroup>
              </template>
              <template v-else>
                <option
                  v-for="entry in speciesOf(catalog, proposal.species.typeId).filter((found) => !found.isPending)"
                  :key="entry.id"
                >
                  {{ entry.name }}
                </option>
              </template>
            </select>
          </label>
          <button
            type="button"
            class="px-2 py-1 rounded border-1 border-slate-300 hover:bg-slate-100 disabled:opacity-50"
            :disabled="busy"
            @click="merge(proposal)"
          >
            Merge
          </button>
          <button
            type="button"
            class="px-2 py-1 rounded bg-red-100 text-red-700 hover:bg-red-200 disabled:opacity-50"
            :disabled="busy"
            @click="reject(proposal)"
          >
            Reject
          </button>
        </div>
      </div>
    </div>
    <template #buttons>
      <button type="button" class="px-4 py-1 border-1 border-slate-300 rounded text-sm hover:bg-slate-100" @click="emit('close')">
        Close
      </button>
    </template>
  </SurveyEntryDialog>
</template>
