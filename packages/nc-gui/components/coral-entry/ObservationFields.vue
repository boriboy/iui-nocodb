<script setup lang="ts">
import type { useAsk } from '~/composables/useAsk'
import type { CoralNames } from '~/composables/useCoralNames'
import {
  CORAL_CATEGORIES,
  CORAL_PCT_LIVING,
  CORAL_SIZES,
  GENUS_ONLY,
  SUBSTRATE_NOTICE,
  WAITING,
  cleanName,
  clearName,
  findName,
  hasField,
  isSizeOptional,
  isSubstrateName,
  isWaitingName,
  nameKey,
  nameOf,
  nameOptions,
  oldNameHint,
  setCategory,
  setName,
  speciesOf,
} from '~/utils/coralNames'
import type { CoralField, CoralLookup, CoralValues } from '~/utils/coralNames'
import { vHeld } from '~/utils/heldValue'

/**
 * What one observation holds, the same in the coral transects and the lagoon: its category and name, the fields that this
 * category has, and the way of a name that is not on the list. `lead` and `count` are the boxes that differ.
 */
const props = defineProps<{
  row: CoralValues
  /** All the rows of the transect or quadrat: a waiting name has one category in all of them */
  rows: CoralValues[]
  /** The transect or quadrat they are stored under, once it is */
  parentId: number | null
  names: CoralNames
  ask: ReturnType<typeof useAsk>['ask']
}>()

/** `changed`: the row holds something else, and what was cleared on the way. `deciding`: a name still needs an answer. */
const emit = defineEmits<{ changed: [notes: string[]]; deciding: [isDeciding: boolean] }>()

const { catalog, survey } = props.names
const isLagoon = survey === 'lagoon'
const listId = useId()
const nameRef = ref<HTMLInputElement | null>(null)

const name = computed(() => nameOf(props.row, catalog.value))
const isWaiting = computed(() => isWaitingName(props.row, catalog.value))
const options = computed(() => nameOptions(catalog.value, props.row.category, survey))
const has = (field: CoralField) => hasField(props.row.category, field, survey)
const hasMeasures = computed(() => has('size') || has('pctLiving') || has('form'))
const remarkSpan = computed(() => {
  const widths: [CoralField, number][] = [
    ['color', 2],
    ['condition', 3],
    ['algaeType', 2],
    ['bleached', 2],
  ]
  return Math.max(2, 12 - widths.reduce((sum, [field, width]) => sum + (has(field) ? width : 0), 0))
})

function set(values: Partial<CoralValues>) {
  Object.assign(props.row, values)
  emit('changed', [])
}

// ---------- category ----------
async function onCategory(event: Event) {
  const box = event.target as HTMLSelectElement
  const category = box.value
  const refuse = (title: string, text: string) => {
    box.value = props.row.category
    return props.ask({ title, text })
  }
  if (isLagoon && category === 'Substrate') return refuse('Substrate', SUBSTRATE_NOTICE)
  const waiting = isWaiting.value ? catalog.value.nameById.get(props.row.typeId as number)! : null
  if (!waiting) {
    emit('changed', setCategory(props.row, category, catalog.value, survey))
    return
  }
  // one name, one category: the proposal and every row here that waits for it take the new one
  if (!category) return refuse('Category', `"${waiting.name}" waits for approval, and a name that waits has a category.`)
  try {
    await props.names.moveWaitingName(waiting, category, props.parentId)
  } catch (error: any) {
    return refuse('The category was not changed', await extractSdkResponseErrorMsg(error))
  }
  const own = setCategory(props.row, category, catalog.value, survey)
  for (const other of props.rows) if (other.typeId === waiting.id) setCategory(other, category, catalog.value, survey)
  emit('changed', own)
}

// ---------- observation ----------
const newName = ref('')
const newNameError = ref('')
/** The text that was brought back into the box to be corrected; left untouched, the row keeps the name it had */
let broughtBack = ''

function onName(event: Event) {
  const box = event.target as HTMLInputElement
  const typed = cleanName(box.value)
  broughtBack = ''
  if (!typed) {
    emit('changed', clearName(props.row, survey))
    return
  }
  const found = findName(typed, catalog.value, survey)
  if (found) {
    // the box shows the spelling of the list, also when the row had this name before
    box.value = found.name
    emit('changed', setName(props.row, found, catalog.value, survey))
    return
  }
  const hint = oldNameHint(typed)
  if (hint || (isLagoon && isSubstrateName(typed, catalog.value))) {
    box.value = name.value
    props.ask({ title: `"${typed}" is not offered here`, text: hint || SUBSTRATE_NOTICE })
    return
  }
  newName.value = typed
  newNameError.value = ''
  emit('deciding', true)
}

function onNameBlur(event: Event) {
  const box = event.target as HTMLInputElement
  if (!broughtBack || newName.value) return
  if (box.value === broughtBack) box.value = name.value
  broughtBack = ''
}

function goBack() {
  const typed = newName.value
  newName.value = ''
  emit('deciding', false)
  nextTick(() => {
    const box = nameRef.value
    if (!box) return
    box.value = typed
    broughtBack = typed
    box.focus()
    box.select()
  })
}

async function propose(category: string) {
  try {
    const proposal = await props.names.proposeName(newName.value, category)
    const notes = setName(props.row, proposal, catalog.value, survey)
    newName.value = ''
    emit('deciding', false)
    emit('changed', notes)
    nextTick(() => nameRef.value?.focus())
  } catch (error: any) {
    newNameError.value = await extractSdkResponseErrorMsg(error)
  }
}

// ---------- species ----------
const species = computed(() => speciesOf(catalog.value, props.row.typeId))
const speciesChoice = computed(() => {
  const { species: own, speciesPending } = props.row
  if (!own) return ''
  if (own === GENUS_ONLY) return GENUS_ONLY
  return `${speciesPending ? 'wait' : 'list'}:${nameKey(own)}`
})
/** Work of long ago, or a name the list has lost, still shows what the row holds */
const isSpeciesUnlisted = computed(
  () =>
    !!speciesChoice.value &&
    speciesChoice.value !== GENUS_ONLY &&
    !species.value.some((entry) => `${entry.isPending ? 'wait' : 'list'}:${nameKey(entry.name)}` === speciesChoice.value),
)

async function onSpecies(event: Event) {
  const box = event.target as HTMLSelectElement
  const choice = box.value
  if (choice === '' || choice === GENUS_ONLY) return set({ species: choice, speciesPending: false })
  if (choice !== 'propose') {
    const picked = species.value.find((entry) => `${entry.isPending ? 'wait' : 'list'}:${nameKey(entry.name)}` === choice)
    if (picked) set({ species: picked.name, speciesPending: picked.isPending })
    return
  }
  box.value = speciesChoice.value
  const typed = await props.ask({
    title: `Propose a new species for ${name.value}`,
    text: 'It is kept on this row as waiting for approval, and the NMP representative / specialist decides it.',
    input: 'Species',
    ok: 'Propose the new species',
    cancel: 'Cancel',
  })
  if (typeof typed !== 'string') return
  if (nameKey(typed) === 'sp' || nameKey(typed) === GENUS_ONLY) return set({ species: GENUS_ONLY, speciesPending: false })
  try {
    const proposal = await props.names.proposeSpecies(props.row.typeId as number, typed)
    set({ species: proposal.name, speciesPending: proposal.isPending })
  } catch (error: any) {
    props.ask({ title: 'The species was not saved', text: await extractSdkResponseErrorMsg(error) })
  }
}

// ---------- color, algae type, condition: the diver can add a value ----------
type OpenLookup = Exclude<CoralLookup, 'form'>
const lookups: { kind: OpenLookup; label: string; span: string }[] = [
  { kind: 'color', label: 'Color', span: 'col-span-2' },
  { kind: 'algaeType', label: 'Algae type', span: 'col-span-2' },
  { kind: 'condition', label: 'Condition', span: 'col-span-3' },
]
// Calcareous algae is a choice of the reef transects only
const lookupValues = (kind: OpenLookup) =>
  catalog.value.lookups[kind]
    .map((entry) => entry.name)
    .filter((value) => !isLagoon || value !== 'Calcareous algae' || value === props.row[kind])

async function onLookup(kind: OpenLookup, label: string, event: Event) {
  const box = event.target as HTMLSelectElement
  if (box.value !== '+') return set({ [kind]: box.value })
  box.value = props.row[kind]
  const typed = await props.ask({
    title: `New ${label.toLowerCase()}`,
    text: 'It joins the list for everybody.',
    input: label,
    ok: 'Add',
    cancel: 'Cancel',
  })
  if (typeof typed !== 'string') return
  try {
    set({ [kind]: (await props.names.addLookup(kind, typed)).name })
  } catch (error: any) {
    props.ask({ title: `The ${label.toLowerCase()} was not saved`, text: await extractSdkResponseErrorMsg(error) })
  }
}
</script>

<template>
  <div>
    <!-- where it is and what it is -->
    <div class="grid grid-cols-12 gap-2 items-end">
      <slot name="lead" />
      <label class="col-span-2 field-label"
        >Category
        <select :value="row.category" data-box="category" class="field-box" @change="onCategory">
          <option value="">- pick -</option>
          <option v-for="entry in CORAL_CATEGORIES[survey]" :key="entry">{{ entry }}</option>
        </select>
      </label>
      <div class="col-span-3">
        <label class="field-label"
          >Observation <span class="hint">(type or pick)</span>
          <input
            ref="nameRef"
            v-held="name"
            type="text"
            :list="listId"
            data-box="observation"
            autocomplete="off"
            :placeholder="isLagoon ? 'Stylo… / Rhytisma / DBC …' : 'Acro… / Sand / DBC …'"
            class="field-box"
            :class="{
              '!border-red-400 !bg-red-50': !name,
              '!border-amber-400 !bg-amber-50': isWaiting,
            }"
            @change="onName"
            @blur="onNameBlur"
          />
        </label>
        <datalist :id="listId">
          <option v-for="option in options" :key="`${option.value} ${option.label}`" :value="option.value">
            {{ option.label }}
          </option>
        </datalist>
        <div v-if="isWaiting" class="waiting mt-1">{{ WAITING }}</div>
      </div>
      <template v-if="has('species') && name">
        <div v-if="isWaiting" class="col-span-2 self-end text-xs text-slate-500 pb-1">Species: after the name is approved</div>
        <div v-else class="col-span-2">
          <label class="field-label"
            >Species <span class="hint">(optional)</span>
            <select
              :value="speciesChoice"
              data-box="species"
              class="field-box"
              :class="{ '!border-amber-400 !bg-amber-50': row.speciesPending }"
              @change="onSpecies"
            >
              <option value="">- {{ name }} sp. / pick -</option>
              <option
                v-for="entry in species.filter((found) => !found.isPending)"
                :key="entry.id"
                :value="`list:${nameKey(entry.name)}`"
              >
                {{ entry.name }}
              </option>
              <option v-if="isSpeciesUnlisted" :value="speciesChoice">{{ row.species }} (not on the list)</option>
              <option :value="GENUS_ONLY">sp. (genus only)</option>
              <option
                v-for="entry in species.filter((found) => found.isPending)"
                :key="entry.id"
                :value="`wait:${nameKey(entry.name)}`"
              >
                {{ entry.name }} (pending)
              </option>
              <option value="propose">+ Propose new species…</option>
            </select>
          </label>
          <div v-if="row.speciesPending" class="waiting mt-1">pending review by the NMP representative / specialist</div>
        </div>
      </template>
      <slot name="count" />
    </div>

    <!-- measurements -->
    <div v-if="hasMeasures" class="grid grid-cols-12 gap-3 mt-3 pt-3 border-t border-slate-100">
      <div v-if="has('size')" class="col-span-3">
        <div class="field-label">
          Size <span v-if="isSizeOptional(row.category)" class="hint">(optional)</span><span v-else class="text-red-500">*</span>
        </div>
        <div class="grid grid-cols-4 gap-0.5" :class="{ required: !row.size && !isSizeOptional(row.category) }">
          <button
            v-for="size in CORAL_SIZES"
            :key="size.code"
            type="button"
            class="pill"
            :class="{ selected: row.size === size.code }"
            :title="size.label"
            :aria-pressed="row.size === size.code"
            @click="set({ size: isSizeOptional(row.category) && row.size === size.code ? '' : size.code })"
          >
            {{ size.code }}
          </button>
        </div>
      </div>
      <div v-if="has('pctLiving')" class="col-span-5">
        <div class="field-label">% Living <span class="text-red-500">*</span></div>
        <div class="grid grid-cols-6 gap-0.5" :class="{ required: row.pctLiving === null }" data-box="living">
          <button
            v-for="share in CORAL_PCT_LIVING"
            :key="share"
            type="button"
            class="pill"
            :class="{ selected: row.pctLiving === share }"
            :aria-pressed="row.pctLiving === share"
            @click="set({ pctLiving: share })"
          >
            {{ share }}
          </button>
        </div>
      </div>
      <label v-if="has('form')" class="col-span-4 field-label"
        >Form <span class="hint">(optional)</span>
        <select
          :value="row.form"
          data-box="form"
          class="field-box"
          @change="set({ form: ($event.target as HTMLSelectElement).value })"
        >
          <option value="">- optional -</option>
          <optgroup v-if="catalog.nameById.get(row.typeId as number)?.typicalForms.length" :label="`Typical for ${name}`">
            <option v-for="form in catalog.nameById.get(row.typeId as number)?.typicalForms" :key="form">{{ form }}</option>
          </optgroup>
          <optgroup label="All forms">
            <option v-for="form in catalog.lookups.form" :key="form.id">{{ form.name }}</option>
          </optgroup>
        </select>
      </label>
    </div>

    <!-- attributes -->
    <div
      v-if="!hasMeasures && (has('color') || has('condition') || has('algaeType') || has('bleached'))"
      class="mt-3 pt-3 border-t border-slate-100 text-[10px] text-slate-500 uppercase tracking-wide font-semibold"
    >
      Attributes
    </div>
    <div class="grid grid-cols-12 gap-3 items-end" :class="hasMeasures ? 'mt-3 pt-3 border-t border-slate-100' : 'mt-1'">
      <template v-for="{ kind, label, span } in lookups" :key="kind">
        <label v-if="has(kind)" class="field-label" :class="span"
          >{{ label }}
          <select :value="row[kind]" :data-box="kind" class="field-box" @change="onLookup(kind, label, $event)">
            <option value="">- {{ label.toLowerCase() }} -</option>
            <option v-for="value in lookupValues(kind)" :key="value">{{ value }}</option>
            <option value="+">+ Add new…</option>
          </select>
        </label>
      </template>
      <div v-if="has('bleached')" class="col-span-2">
        <div class="field-label">Bleached</div>
        <label class="inline-flex items-center gap-2 text-xs cursor-pointer py-1">
          <input
            type="checkbox"
            :checked="row.bleached"
            data-box="bleached"
            @change="set({ bleached: ($event.target as HTMLInputElement).checked })"
          />
          <span class="font-medium">{{ row.bleached ? 'Yes' : 'No' }}</span>
        </label>
      </div>
      <label class="field-label" :style="{ gridColumn: `span ${remarkSpan} / span ${remarkSpan}` }"
        >Remark
        <input
          v-held="row.remark"
          type="text"
          dir="auto"
          data-box="remark"
          placeholder="notes…"
          class="field-box"
          @input="set({ remark: ($event.target as HTMLInputElement).value })"
        />
      </label>
    </div>

    <CoralEntryNewNameWindow
      v-if="newName"
      :typed="newName"
      :category="row.category"
      :survey="survey"
      :can-decide="names.canDecide.value"
      :error="newNameError"
      @back="goBack"
      @propose="propose"
    />
  </div>
</template>

<style scoped lang="scss">
.field-label,
:slotted(.field-label) {
  @apply block text-[10px] text-slate-500 uppercase tracking-wide;
}

.field-box,
:slotted(.field-box) {
  @apply block mt-1 w-full border-1 border-slate-300 rounded bg-white px-2 py-1 text-xs text-slate-800 normal-case tracking-normal;
}

select.field-box {
  @apply pr-6;
}

.hint,
:slotted(.hint) {
  @apply text-slate-400 font-normal normal-case;
}

.waiting {
  @apply inline-block text-[10px] bg-amber-100 text-amber-800 rounded px-1.5 py-0.5 font-semibold;
}

.pill {
  @apply mt-1 py-0.5 text-[11px] rounded border-1 border-slate-300 bg-white hover:bg-slate-100;

  &.selected {
    background: var(--entry-accent);
    border-color: var(--entry-accent);
    color: #fff;
  }
}

.required {
  @apply rounded p-0.5 border-1 border-red-600 bg-red-100;
}
</style>
