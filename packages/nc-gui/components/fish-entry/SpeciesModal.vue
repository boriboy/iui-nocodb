<script setup lang="ts">
import { fishNameKey, fishSpeciesFormProblem } from '~/utils/fishEntry'
import type { FishCatalog, FishSpeciesEntry, FishSpeciesForm } from '~/utils/fishEntry'

const props = defineProps<{
  catalog: FishCatalog
  canEdit: boolean
  save: (id: number, form: FishSpeciesForm) => Promise<void>
}>()
const emit = defineEmits<{ close: [] }>()

const search = ref('')
const openId = ref<number | null>(null)
const form = ref<FishSpeciesForm | null>(null)
const problem = ref('')
const isBusy = ref(false)

const familyOf = (entry: FishSpeciesEntry) => (entry.familyId ? props.catalog.familyById.get(entry.familyId)?.family ?? '' : '')
const traitsOf = (entry: FishSpeciesEntry) =>
  [entry.he, entry.habitat, entry.schooling, entry.diet, entry.tc, entry.fishbaseId ? `FB ${entry.fishbaseId}` : '']
    .filter(Boolean)
    .join(' · ') || 'nothing recorded'

const list = computed(() => {
  const query = fishNameKey(search.value)
  return props.catalog.species
    .filter((entry) => !query || [entry.species, entry.he, familyOf(entry)].some((value) => fishNameKey(value).includes(query)))
    .sort((a, b) => familyOf(a).localeCompare(familyOf(b)) || a.species.localeCompare(b.species))
})

function toggle(entry: FishSpeciesEntry) {
  problem.value = ''
  openId.value = openId.value === entry.id ? null : entry.id
  form.value = {
    family: familyOf(entry),
    familyHebrew: '',
    he: entry.he,
    fishbase: entry.fishbaseId ? String(entry.fishbaseId) : '',
    tc: entry.tc,
    habitat: entry.habitat,
    schooling: entry.schooling,
    diet: entry.diet,
    level: entry.entryLevel,
  }
}

async function onSave() {
  if (!form.value || openId.value === null || isBusy.value) return
  problem.value = fishSpeciesFormProblem(form.value, props.catalog, false)
  if (problem.value) return
  isBusy.value = true
  try {
    await props.save(openId.value, form.value)
    openId.value = null
  } catch (error) {
    problem.value = await extractSdkResponseErrorMsg(error as any)
  } finally {
    isBusy.value = false
  }
}
</script>

<template>
  <SurveyEntryDialog
    :title="canEdit ? 'Species list - edit traits' : 'Species list (view only)'"
    tone="plain"
    width="48rem"
    @close="emit('close')"
  >
    <p class="text-xs text-slate-500 mb-2">
      {{
        canEdit
          ? 'Traits are stored once per species. Change one here and every row that uses it follows, including rows already entered.'
          : "Search the list to see each species' traits. The list is kept by the NMP representative and cannot be changed here. A fish that is not on the list can still be typed in a row - it is held as waiting for approval."
      }}
    </p>
    <div class="flex gap-2 items-center mb-2">
      <input
        v-model="search"
        type="text"
        data-autofocus
        dir="auto"
        placeholder="search by species, Hebrew name or family"
        class="flex-1 border-1 rounded px-2 py-1 text-sm"
      />
      <span class="text-xs text-slate-500">{{ list.length }} of {{ catalog.species.length }}</span>
    </div>
    <div class="space-y-1 max-h-[26rem] overflow-y-auto">
      <div v-for="entry in list" :key="entry.id" class="border-1 border-slate-200 rounded p-2" :data-species="entry.species">
        <div class="flex items-center justify-between gap-2">
          <div class="min-w-0">
            <div class="text-sm font-medium truncate">
              {{ entry.species }}
              <span v-if="entry.status !== 'active'" class="text-[10px] bg-amber-100 text-amber-800 rounded px-1.5 py-0.5">{{
                entry.status === 'pending' ? 'waiting for approval' : entry.status
              }}</span>
            </div>
            <div class="text-[11px] text-slate-500 truncate">{{ familyOf(entry) }} &middot; {{ traitsOf(entry) }}</div>
          </div>
          <button
            v-if="canEdit && entry.status === 'active'"
            type="button"
            class="px-2 py-1 text-xs rounded shrink-0"
            :class="openId === entry.id ? 'bg-slate-200' : 'bg-sky-600 text-white'"
            @click="toggle(entry)"
          >
            {{ openId === entry.id ? 'Close' : 'Edit' }}
          </button>
        </div>
        <template v-if="canEdit && openId === entry.id && form">
          <FishEntrySpeciesForm v-model="form" :catalog="catalog" class="mt-2">
            <button
              type="button"
              class="px-2 py-1 text-xs bg-emerald-600 text-white rounded disabled:opacity-50"
              :disabled="isBusy"
              @click="onSave"
            >
              Save
            </button>
            <button type="button" class="px-2 py-1 text-xs bg-slate-200 rounded" @click="openId = null">Cancel</button>
            <a
              :href="`https://www.fishbase.se/search.php?q=${encodeURIComponent(entry.species)}`"
              target="_blank"
              rel="noopener noreferrer"
              class="text-xs text-sky-700 underline ml-1"
              >FishBase</a
            >
          </FishEntrySpeciesForm>
          <p v-if="problem" role="alert" class="text-[11px] text-rose-600 mt-1">{{ problem }}</p>
        </template>
      </div>
      <p v-if="!list.length" class="text-sm text-slate-400">Nothing matches.</p>
    </div>
    <template #buttons>
      <button type="button" class="px-3 py-1.5 bg-slate-200 rounded text-sm" @click="emit('close')">Done</button>
    </template>
  </SurveyEntryDialog>
</template>
