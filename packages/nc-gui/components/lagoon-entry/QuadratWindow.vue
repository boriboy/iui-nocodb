<script setup lang="ts">
import type { useAsk } from '~/composables/useAsk'
import type { LagoonEntry } from '~/composables/useLagoonEntry'
import { useNmpDisplay } from '~/composables/useNmpDisplay'
import { useSteadyClicks } from '~/composables/useSteadyClicks'
import { beepWarning, moveBetweenFields } from '~/utils/entryPage'
import { WAITING, coralSummary, isWaitingName, nameOf } from '~/utils/coralNames'
import {
  LAGOON_QUADRATS,
  SUBSTRATES,
  fillLastTo100,
  followCategory,
  isEmptyObservation,
  lagoonGaps,
  parseLagoonCount,
  quadratHasData,
  quadratProblems,
  quadratWaiting,
  setSubstrate,
  substrateTotal,
} from '~/utils/lagoonEntry'
import type { LagoonObservation, Substrate } from '~/utils/lagoonEntry'
import { vHeld } from '~/utils/heldValue'

/** `askDelete`: asks first and deletes the quadrat. True when it is gone, and this window with it. */
const props = defineProps<{
  entry: LagoonEntry
  ask: ReturnType<typeof useAsk>['ask']
  askDelete: () => Promise<boolean>
}>()

const { names, survey, quadrat, isUnsaved, saveError } = props.entry
const { catalog, samplers } = names
const { themeClass, themeStyle } = useNmpDisplay()

const boxRef = ref<HTMLElement | null>(null)
useSteadyClicks(boxRef)
const isDeciding = ref(false)
const isClosing = ref(false)
const total = computed(() => (quadrat.value ? substrateTotal(quadrat.value) : 0))
const samplerChoices = computed(() => samplers.value.filter(({ offered, id }) => offered || id === quadrat.value?.samplerId))

const observations = computed(() => quadrat.value?.observations ?? [])
const openKey = ref<number | null>(observations.value[observations.value.length - 1]?.key ?? null)
const openRow = computed(() => observations.value.find((row) => row.key === openKey.value))

const commitActiveBox = () => {
  const active = document.activeElement as HTMLElement | null
  if (active && boxRef.value?.contains(active)) active.blur()
}
const tell = (title: string, text: string) => props.ask({ title, text })

// ---------- the header and the substrate ----------
function setSampler(event: Event) {
  const { value } = event.target as HTMLSelectElement
  const samplerId = Number(value) || null
  const entry = quadrat.value!
  entry.samplerId = samplerId
  props.entry.changed()
  // the line takes the name too: the next quadrat on it starts with it
  props.entry.setLineSampler(entry.x, samplerId).catch(async (error) => {
    tell('The sampler of the line was not saved', await extractSdkResponseErrorMsg(error))
  })
}
function setDate(event: Event) {
  const box = event.target as HTMLInputElement
  const entry = quadrat.value!
  if (box.value && box.value.slice(0, 4) !== survey.value!.date.slice(0, 4)) {
    tell('The date was not changed', `This is the survey of ${survey.value!.date.slice(0, 4)}: a survey is a year.`)
    box.value = entry.date
    return
  }
  if (!box.value) box.value = entry.date
  else {
    entry.date = box.value
    props.entry.changed()
  }
}
async function setStatus(event: Event) {
  const box = event.target as HTMLSelectElement
  try {
    await props.entry.setStatus(survey.value!, box.value === 'done')
  } catch (error: any) {
    box.value = survey.value!.isDone ? 'done' : 'on_work'
    tell('The status was not saved', await extractSdkResponseErrorMsg(error))
  }
}
function pickSubstrate(key: Substrate, share: number) {
  if (setSubstrate(quadrat.value!, key, share)) props.entry.changed()
  else tell('Substrate cover', 'Cannot exceed 100% total cover.')
}
function fillLast() {
  fillLastTo100(quadrat.value!)
  props.entry.changed()
}
function setNotes(event: Event) {
  quadrat.value!.notes = (event.target as HTMLTextAreaElement).value
  props.entry.changed()
}

// ---------- observations ----------
function warnAbout(row: LagoonObservation | undefined) {
  if (!row || isEmptyObservation(row) || !observations.value.includes(row)) return false
  const gaps = lagoonGaps(row)
  if (!gaps.length) return false
  beepWarning()
  props.ask({
    title: 'Missing required data',
    text: `Observation #${observations.value.indexOf(row) + 1}${
      row.typeId ? ` (${nameOf(row, catalog.value)})` : ''
    } has no: ${gaps.join(', ')}.\n\nPlease fill it in before finishing the quadrat.`,
    tone: 'red',
  })
  return true
}
/** Closes the open card, and says what it still needs. '' while a name has to be decided: then it stays open. */
function leaveRow(): '' | 'complete' | 'warned' {
  commitActiveBox()
  if (isDeciding.value) return ''
  const row = openRow.value
  if (row?.said.length && Date.now() - row.saidAt > 400) row.said = []
  openKey.value = null
  return warnAbout(row) ? 'warned' : 'complete'
}
function open(row: LagoonObservation) {
  if (!leaveRow()) return
  openKey.value = row.key
  row.saidAt = Date.now()
}
function add() {
  const left = leaveRow()
  if (!left) return
  const row = props.entry.addObservation()
  openKey.value = row.key
  // the window about the observation before has the keyboard first
  if (left === 'complete') nextTick(() => boxRef.value?.querySelector<HTMLElement>('[data-box="observation"]')?.focus())
}
function onChanged(row: LagoonObservation, notes: string[]) {
  followCategory(row)
  if (notes.length) Object.assign(row, { said: notes, saidAt: Date.now() })
  props.entry.changed()
}
function setCount(row: LagoonObservation, event: Event) {
  const box = event.target as HTMLInputElement
  const count = parseLagoonCount(box.value)
  if (count === undefined) {
    tell('The count was not changed', `"${box.value}" is not a count. Type a whole number of 1 or more.`)
    box.value = row.count === null ? '' : String(row.count)
    return
  }
  Object.assign(row, { count, isCountTouched: true })
  props.entry.changed()
}
function removeRow(row: LagoonObservation) {
  const index = observations.value.indexOf(row)
  props.entry.deleteObservation(row)
  if (openKey.value === row.key) openKey.value = (observations.value[index] ?? observations.value[index - 1])?.key ?? null
}

// ---------- closing ----------
const warning = ref<{ problems: string[]; waiting: string[] } | null>(null)
async function close(isForced = false) {
  commitActiveBox()
  if (isDeciding.value || isClosing.value || !quadrat.value) return
  const entry = quadrat.value
  const problems = quadratHasData(entry) ? quadratProblems(entry, catalog.value) : []
  if (problems.length && !isForced) {
    warning.value = { problems, waiting: quadratWaiting(entry, catalog.value) }
    beepWarning()
    return
  }
  warning.value = null
  isClosing.value = true
  try {
    await props.entry.closeQuadrat()
  } catch {
    // saveError says what went wrong; the window stays, with a way to close it without saving
  } finally {
    isClosing.value = false
  }
}
async function closeWithoutSaving() {
  const isSure = await props.ask({
    title: 'Close without saving?',
    text: 'What you typed in this quadrat since the last save is lost.',
    ok: 'Close without saving',
    cancel: 'Stay',
    tone: 'red',
  })
  if (isSure) await props.entry.closeQuadrat(true).catch(() => {})
}
async function remove() {
  commitActiveBox()
  if (isDeciding.value) return
  // nothing was entered, so there is nothing to ask
  if (!quadratHasData(quadrat.value!)) return close(true)
  await props.askDelete()
}

function onEscape() {
  if (openKey.value !== null) leaveRow()
  else close()
}
onMounted(() => boxRef.value?.focus())
</script>

<template>
  <Teleport to="body">
    <div :class="themeClass" :style="themeStyle" style="--entry-accent: #0d9488">
      <div
        v-if="quadrat && survey"
        class="quadrat-overlay fixed inset-0 bg-black/40 flex items-start justify-center overflow-y-auto py-6 px-4 text-sm"
      >
        <div
          ref="boxRef"
          tabindex="-1"
          role="dialog"
          aria-modal="true"
          :aria-label="`Quadrat X=${quadrat.x}, Y=${quadrat.y}`"
          class="bg-white text-slate-800 rounded-lg shadow-2xl w-[1100px] max-w-full outline-none"
          data-testid="quadrat-window"
          @keydown.esc.stop.prevent="onEscape"
        >
          <div class="px-4 py-3 bg-teal-900 text-white rounded-t-lg flex items-center gap-3">
            <div class="font-semibold">
              Quadrat <span class="font-mono">X={{ quadrat.x }}, Y={{ quadrat.y }}</span>
            </div>
            <span v-if="saveError" role="alert" class="ml-auto bg-red-100 text-red-800 rounded px-2 py-1 text-xs font-semibold">
              Not saved: {{ saveError }}
              <button type="button" class="underline" @click="entry.flush().catch(() => {})">Try again</button>
              &middot;
              <button type="button" class="underline" @click="closeWithoutSaving">Close without saving</button>
            </span>
            <span v-else class="ml-auto text-xs opacity-75" data-testid="lagoon-save-state">{{
              isUnsaved ? 'Saving…' : 'Saved as you type'
            }}</span>
            <button
              type="button"
              class="px-3 py-1 rounded border-1 border-white text-white text-sm font-semibold hover:bg-white/20"
              title="Everything is saved as you type - this closes the quadrat"
              @click="close()"
            >
              &#10005; Close
            </button>
          </div>

          <div class="px-4 py-3 bg-slate-100 border-b border-slate-200 grid grid-cols-12 gap-3 items-end text-xs text-slate-600">
            <label class="col-span-1"
              >X
              <input :value="quadrat.x" type="text" class="head-box font-mono" disabled />
            </label>
            <label class="col-span-1"
              >Y
              <input :value="quadrat.y" type="text" class="head-box font-mono" disabled />
            </label>
            <label class="col-span-2" title="The day this quadrat was dived. The next quadrat starts with the same day."
              >Date
              <input v-held="quadrat.date" type="date" name="date" class="head-box font-mono" @change="setDate" />
            </label>
            <label class="col-span-5"
              >Sampler
              <span class="text-slate-400"
                >(X={{ quadrat.x }}) - shared by every Y on this X-line. Editing it makes the new name the X-line default; future
                quadrats on this X pick it up automatically.</span
              >
              <select :value="quadrat.samplerId ?? ''" name="sampler" class="head-box" @change="setSampler">
                <option value="">- pick -</option>
                <option v-for="sampler in samplerChoices" :key="sampler.id" :value="sampler.id">{{ sampler.name }}</option>
              </select>
            </label>
            <label class="col-span-3"
              >Survey status
              <span class="text-slate-400">- turns to "Done" by itself at {{ LAGOON_QUADRATS }} quadrats</span>
              <select :value="survey.isDone ? 'done' : 'on_work'" name="status" class="head-box" @change="setStatus">
                <option value="on_work">On work</option>
                <option value="done">Done</option>
              </select>
            </label>
          </div>

          <div class="grid grid-cols-12 border-b border-slate-200">
            <!-- the floor -->
            <div class="col-span-4 border-r border-slate-200 p-5 bg-teal-50">
              <div class="text-xs font-semibold text-teal-900 uppercase tracking-wide mb-3">
                Substrate cover (must sum to 100%)
              </div>
              <div class="space-y-4">
                <div v-for="{ key, label } in SUBSTRATES" :key="key" :data-substrate="key">
                  <div class="flex items-center justify-between mb-1.5">
                    <span class="text-xs font-semibold">{{ label }}</span>
                    <span
                      class="font-mono font-semibold"
                      :class="quadrat.substrate[key] === null ? 'text-slate-400' : 'text-teal-700'"
                      >{{ quadrat.substrate[key] === null ? '-' : `${quadrat.substrate[key]}%` }}</span
                    >
                  </div>
                  <div class="shares">
                    <button
                      v-for="share in 11"
                      :key="share"
                      type="button"
                      class="share"
                      :class="{ selected: quadrat.substrate[key] === (share - 1) * 10 }"
                      :aria-pressed="quadrat.substrate[key] === (share - 1) * 10"
                      @click="pickSubstrate(key, (share - 1) * 10)"
                    >
                      {{ (share - 1) * 10 }}
                    </button>
                  </div>
                </div>
              </div>
              <div class="mt-3 flex items-center justify-between">
                <span class="text-xs text-slate-600">Total</span>
                <span
                  class="font-mono font-bold px-3 py-1 rounded"
                  :class="total === 100 ? 'bg-green-100 text-green-800' : 'bg-red-100 text-red-800'"
                  data-testid="substrate-total"
                  >{{ total }}%</span
                >
              </div>
              <button type="button" class="share !px-2 mt-3" @click="fillLast">Fill last to 100</button>
              <label class="block mt-4 text-xs font-semibold text-slate-700"
                >Quadrat notes
                <textarea
                  v-held="quadrat.notes"
                  name="notes"
                  rows="3"
                  dir="auto"
                  class="head-box font-normal"
                  @input="setNotes"
                ></textarea>
              </label>
            </div>

            <!-- what was found -->
            <div class="col-span-8 p-5 min-w-0">
              <div class="text-xs font-semibold text-teal-900 uppercase tracking-wide mb-4">Observations in this quadrat</div>
              <div v-if="!observations.length" class="py-4 text-center text-slate-400 italic text-xs">
                No observations yet. Click "+ Add observation" below - or leave the quadrat as substrate-only.
              </div>
              <div v-else class="space-y-3">
                <template v-for="(row, index) in observations" :key="row.key">
                  <div
                    v-if="row.key === openKey"
                    class="rounded-lg border-1 border-slate-300 bg-white p-3 ring-1 ring-slate-200"
                    data-testid="lagoon-open-row"
                    @keydown="moveBetweenFields"
                  >
                    <div v-if="row.said.length" class="said mb-2" role="status">
                      <div v-for="line in row.said" :key="line">{{ line }}</div>
                    </div>
                    <CoralEntryObservationFields
                      :row="row"
                      :rows="observations"
                      :parent-id="quadrat.id"
                      :names="names"
                      :ask="ask"
                      @changed="onChanged(row, $event)"
                      @deciding="isDeciding = $event"
                    >
                      <template #lead>
                        <div class="col-span-1 flex items-start justify-between gap-1">
                          <div>
                            <div class="field-label">Obs</div>
                            <div class="font-bold text-slate-700 text-base leading-tight">#{{ index + 1 }}</div>
                          </div>
                          <div class="flex flex-col items-center">
                            <button
                              type="button"
                              class="text-slate-500 hover:text-slate-800 text-lg leading-none px-1"
                              title="Collapse this observation"
                              aria-label="Collapse this observation"
                              @click="leaveRow"
                            >
                              &#9652;
                            </button>
                            <button
                              type="button"
                              class="text-red-500 hover:text-red-700 text-sm leading-none px-1"
                              title="Delete this observation"
                              aria-label="Delete this observation"
                              @click="removeRow(row)"
                            >
                              &#10005;
                            </button>
                          </div>
                        </div>
                      </template>
                      <template #count>
                        <label v-if="row.category" class="col-span-2 field-label"
                          >Count
                          <input
                            v-held="row.count"
                            type="text"
                            inputmode="numeric"
                            autocomplete="off"
                            data-box="count"
                            :placeholder="row.category === 'Algae' ? 'not counted' : ''"
                            class="field-box"
                            :class="{ '!border-red-400': lagoonGaps(row).includes('Count') }"
                            @change="setCount(row, $event)"
                          />
                        </label>
                      </template>
                    </CoralEntryObservationFields>
                  </div>
                  <div
                    v-else
                    role="button"
                    tabindex="0"
                    class="rounded-lg border-1 border-slate-200 bg-slate-50 px-3 py-2 flex flex-wrap items-center gap-2 cursor-pointer hover:bg-slate-100 text-xs"
                    data-testid="lagoon-closed-row"
                    @click="open(row)"
                    @keydown.enter.self.prevent="open(row)"
                    @keydown.space.self.prevent="open(row)"
                  >
                    <b class="text-slate-500 w-6">#{{ index + 1 }}</b>
                    <span v-if="row.category" class="tag bg-teal-100 text-teal-800">{{ row.category }}</span>
                    <span v-if="row.typeId" class="font-medium"
                      >{{ nameOf(row, catalog) }} <i v-if="row.species">{{ row.species }}</i></span
                    >
                    <i v-else class="text-red-500">empty observation</i>
                    <span v-if="isWaitingName(row, catalog)" class="tag bg-amber-100 text-amber-800">{{ WAITING }}</span>
                    <span v-if="row.count !== null && row.count !== 1" class="font-mono text-slate-500"
                      >&times;{{ row.count }}</span
                    >
                    <span class="text-slate-500 flex-1 truncate">{{ coralSummary(row) }}</span>
                    <span v-if="!isEmptyObservation(row) && lagoonGaps(row).length" class="tag bg-red-100 text-red-800"
                      >missing: {{ lagoonGaps(row).join(', ') }}</span
                    >
                    <span v-if="row.speciesPending" class="tag bg-amber-100 text-amber-800">species pending</span>
                    <span class="text-[10px] text-slate-400 uppercase tracking-wide">click to expand &darr;</span>
                    <button
                      type="button"
                      class="text-red-500 hover:text-red-700 text-sm"
                      title="Delete this observation"
                      :aria-label="`Delete observation ${index + 1}`"
                      @click.stop="removeRow(row)"
                    >
                      &#10005;
                    </button>
                    <span v-if="row.said.length" class="said w-full" role="status">{{ row.said.join(' ') }}</span>
                  </div>
                </template>
              </div>
              <div class="mt-4 pt-3 border-t border-slate-200 flex items-center justify-between">
                <span class="text-[10px] text-slate-500">Tip: typing the genus auto-fills the Category.</span>
                <button type="button" class="px-3 py-1 bg-teal-600 text-white rounded text-xs hover:bg-teal-700" @click="add">
                  + Add observation
                </button>
              </div>
            </div>
          </div>

          <div class="px-4 py-3 bg-slate-50 rounded-b-lg flex items-center justify-between gap-3">
            <button
              type="button"
              class="px-3 py-1 border-1 border-red-500 text-red-700 bg-white rounded text-sm hover:bg-red-50"
              title="Take this quadrat out of the survey - for example one entered at the wrong position. You are asked first."
              @click="remove"
            >
              Delete this quadrat
            </button>
            <button
              type="button"
              class="px-4 py-1 bg-teal-700 text-white rounded text-sm hover:bg-teal-800 disabled:opacity-50"
              :disabled="isClosing"
              @click="close()"
            >
              &#10005; Done - Close
            </button>
          </div>
        </div>
      </div>
    </div>

    <SurveyEntryDialog
      v-if="warning && quadrat"
      :title="`Quadrat X=${quadrat.x}, Y=${quadrat.y} is not complete`"
      tone="red"
      role="alertdialog"
      @close="warning = null"
    >
      <ul class="list-disc pl-5 text-red-700 font-semibold space-y-0.5">
        <li v-for="problem in warning.problems" :key="problem">{{ problem }}</li>
      </ul>
      <template v-if="warning.waiting.length">
        <p class="mt-3 text-xs font-semibold text-slate-600 mb-1">For your information - not counted above:</p>
        <div v-for="line in warning.waiting" :key="line" class="said mb-1">{{ line }}</div>
      </template>
      <p class="mt-3 text-xs text-slate-500">
        Everything you entered is kept either way. A quadrat closed while it is not complete gets a red frame on the grid.
      </p>
      <template #buttons>
        <button type="button" class="px-3 py-1 border-1 border-slate-400 rounded text-sm hover:bg-slate-100" @click="close(true)">
          Close anyway
        </button>
        <button
          type="button"
          data-autofocus
          class="px-4 py-1 bg-teal-700 text-white rounded text-sm font-semibold hover:bg-teal-800"
          @click="warning = null"
        >
          Go back and fix
        </button>
      </template>
    </SurveyEntryDialog>
  </Teleport>
</template>

<style scoped lang="scss">
// under the windows that ask something about it
.quadrat-overlay {
  z-index: 1900;
}

.head-box {
  @apply block mt-1 w-full border-1 border-slate-300 rounded bg-white px-2 py-1 text-xs text-slate-800;
}

.shares {
  display: grid;
  grid-template-columns: repeat(11, minmax(0, 1fr));
  gap: 2px;
}

.share {
  @apply py-1 text-[11px] rounded border-1 border-slate-300 bg-white hover:bg-slate-100;

  &.selected {
    background: var(--entry-accent);
    border-color: var(--entry-accent);
    color: #fff;
  }
}

.tag {
  @apply px-1.5 rounded-full text-[10px] font-semibold whitespace-nowrap;
}

.said {
  @apply border-1 border-amber-300 bg-amber-50 rounded px-2 py-1 text-xs text-amber-900;
}
</style>
