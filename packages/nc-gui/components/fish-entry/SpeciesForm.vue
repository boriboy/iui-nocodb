<script setup lang="ts">
import { FISH_TRAIT_CHOICES, fishFamilyChoices, fishNameKey } from '~/utils/fishEntry'
import type { FishCatalog, FishSpeciesForm } from '~/utils/fishEntry'

const props = defineProps<{ catalog: FishCatalog; showLevel?: boolean }>()
const form = defineModel<FishSpeciesForm>({ required: true })

const listId = useId()
const families = computed(() => fishFamilyChoices(props.catalog))
const isNewFamily = computed(() => !!form.value.family.trim() && !props.catalog.familyByName.has(fishNameKey(form.value.family)))
const traits = [
  { key: 'tc' as const, label: 'Transient / Cryptic' },
  { key: 'habitat' as const, label: 'Habitat' },
  { key: 'schooling' as const, label: 'Schooling' },
  { key: 'diet' as const, label: 'Diet' },
]
const levels = [
  { value: 'species', label: 'Species' },
  { value: 'genus', label: 'Genus' },
  { value: 'family', label: 'Family' },
  { value: 'family_group', label: 'Family group' },
]
</script>

<template>
  <div class="grid grid-cols-2 md:grid-cols-4 gap-2 text-[11px] text-slate-600">
    <label
      >Family
      <input v-model="form.family" type="text" :list="listId" name="family" class="w-full border-1 rounded px-2 py-1 text-xs" />
      <datalist :id="listId">
        <option v-for="entry in families" :key="entry.id" :value="entry.family">{{ entry.he }}</option>
      </datalist>
    </label>
    <label v-if="isNewFamily"
      >New family - its Hebrew name
      <input
        v-model="form.familyHebrew"
        type="text"
        name="familyHebrew"
        dir="rtl"
        class="w-full border-1 rounded px-2 py-1 text-xs"
      />
    </label>
    <label
      >Hebrew name
      <input
        v-model="form.he"
        type="text"
        name="he"
        dir="rtl"
        maxlength="100"
        class="w-full border-1 rounded px-2 py-1 text-xs"
      />
    </label>
    <label
      >FishBase #
      <input
        v-model="form.fishbase"
        type="text"
        name="fishbase"
        inputmode="numeric"
        placeholder="number, or NA"
        class="w-full border-1 rounded px-2 py-1 text-xs"
      />
    </label>
    <label v-for="trait in traits" :key="trait.key"
      >{{ trait.label }}
      <select v-model="form[trait.key]" :name="trait.key" class="w-full border-1 rounded px-2 py-1 text-xs">
        <option value="">-</option>
        <option v-for="value in FISH_TRAIT_CHOICES[trait.key]" :key="value">{{ value }}</option>
      </select>
    </label>
    <label v-if="showLevel"
      >Level
      <select v-model="form.level" name="level" class="w-full border-1 rounded px-2 py-1 text-xs">
        <option v-for="level in levels" :key="level.value" :value="level.value">{{ level.label }}</option>
      </select>
    </label>
    <div class="flex items-end gap-1"><slot /></div>
  </div>
</template>
