<script setup lang="ts">
import { useAsk } from '~/composables/useAsk'
import { useLagoonEntry } from '~/composables/useLagoonEntry'
import { useNmpDisplay } from '~/composables/useNmpDisplay'
import {
  LAGOON_QUADRATS,
  LAGOON_X,
  LAGOON_Y,
  quadratHolds,
  quadratKey,
  quadratProblems,
  substrateTotal,
} from '~/utils/lagoonEntry'
import type { LagoonQuadrat, LagoonSurvey } from '~/utils/lagoonEntry'
import { vHeld } from '~/utils/heldValue'

definePageMeta({
  hideHeader: true,
  hasSidebar: true,
})

const entry = useLagoonEntry()
const { names, surveys, quadratsOf, survey, quadrats, quadrat, isUnsaved } = entry
const { catalog, samplers, samplerName, waitingCount } = names
const { themeClass, themeStyle } = useNmpDisplay()
const { question, ask, tell, answer } = useAsk()

const isBusy = ref(true)
const errorMsg = ref('')
const isOperating = ref(false)
const isProposalsOpen = ref(false)
const isSamplersOpen = ref(false)

async function init() {
  isBusy.value = true
  errorMsg.value = ''
  try {
    await entry.load()
  } catch (error: any) {
    errorMsg.value = await extractSdkResponseErrorMsg(error)
  } finally {
    isBusy.value = false
  }
}

/** Runs one step; what goes wrong is said in a window, and the step counts as not done */
async function run(step: () => Promise<unknown>) {
  if (isOperating.value) return false
  isOperating.value = true
  try {
    await step()
    return true
  } catch (error: any) {
    tell('This did not work', error?.response ? await extractSdkResponseErrorMsg(error) : error.message)
    return false
  } finally {
    isOperating.value = false
  }
}

// ---------- the list of surveys ----------
const find = reactive({ from: '', to: '', samplerId: '' as number | '' })
const shownSurveys = computed(() =>
  surveys.value.filter(
    (row) =>
      (!find.from || row.date >= find.from) &&
      (!find.to || row.date <= find.to) &&
      (!find.samplerId || samplersOf(row).includes(find.samplerId)),
  ),
)
function samplersOf(row: LagoonSurvey) {
  return [...new Set([...Object.values(row.samplersByX), ...(quadratsOf.value[row.id]?.samplerIds ?? [])])]
}
const samplersText = (row: LagoonSurvey) =>
  samplersOf(row).map(samplerName).filter(Boolean).join(', ') || 'per X-line (set inside)'

/** The box shows again what is stored when a change was not taken */
async function change(row: LagoonSurvey, event: Event, step: (value: string) => Promise<unknown>, stored: () => string) {
  const box = event.target as HTMLInputElement
  if (!(await run(() => step(box.value)))) box.value = stored()
}
const onDate = (row: LagoonSurvey, event: Event) =>
  change(
    row,
    event,
    async (date) => {
      if (!date) throw new Error('A survey has a date.')
      await entry.setDate(row, date)
    },
    () => row.date,
  )

const newSurvey = ref<{ date: string; notes: string; isTest: boolean } | null>(null)
const newSurveyError = ref('')
function openNewSurvey() {
  const now = new Date()
  newSurveyError.value = ''
  newSurvey.value = {
    date: new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10),
    notes: '',
    isTest: false,
  }
}
async function confirmNewSurvey() {
  if (isOperating.value) return
  newSurveyError.value = newSurvey.value!.date ? '' : 'Fill in the date first.'
  if (newSurveyError.value) return
  isOperating.value = true
  try {
    await entry.createSurvey(newSurvey.value!)
    newSurvey.value = null
  } catch (error: any) {
    newSurveyError.value = error?.response ? await extractSdkResponseErrorMsg(error) : error.message
  } finally {
    isOperating.value = false
  }
}
async function openSamplers(row: LagoonSurvey) {
  if (await run(() => entry.openSurvey(row.id))) isSamplersOpen.value = true
}
async function askDeleteSurvey(row: LagoonSurvey) {
  const count = quadratsOf.value[row.id]?.count ?? 0
  const isSure = await ask({
    title: `Delete the ${row.isTest ? 'practice ' : ''}survey of ${row.date}?`,
    text: `${
      count ? `Its ${count} quadrat${count === 1 ? ' is' : 's are'} deleted with it.` : 'It has no quadrats.'
    } This cannot be undone.`,
    ok: 'Delete survey',
    cancel: 'Keep it',
    tone: 'red',
  })
  if (isSure) await run(() => entry.deleteSurvey(row))
}

// ---------- the grid ----------
const filled = computed(() => Object.keys(quadrats.value).length)
const problemsOf = (cell: LagoonQuadrat) => quadratProblems(cell, catalog.value)
const at = (x: number, y: number): LagoonQuadrat | undefined => quadrats.value[quadratKey(x, y)]
function cellTitle(x: number, y: number) {
  const cell = at(x, y)
  if (!cell) return `X=${x}, Y=${y} - empty`
  const problems = problemsOf(cell)
  return (
    `X=${x}, Y=${y} - ${cell.observations.length} obs, substrate sum ${substrateTotal(cell)}%` +
    `${problems.length ? ` - NOT COMPLETE: ${problems.join('; ')}` : ''} - click to open, right-click to delete`
  )
}
function cellText(cell: LagoonQuadrat | undefined) {
  if (!cell) return ''
  if (cell.observations.length) return cell.observations.length
  return substrateTotal(cell) === 100 ? '' : `${substrateTotal(cell)}%`
}
const samplerChoices = (x: number) =>
  samplers.value.filter((sampler) => sampler.offered || sampler.id === survey.value?.samplersByX[x])
const onLineSampler = (x: number, event: Event) => {
  const box = event.target as HTMLSelectElement
  return change(
    survey.value!,
    event,
    (value) => entry.setLineSampler(x, Number(value) || null),
    () => String(survey.value?.samplersByX[x] ?? (box.value = '')),
  )
}

/** From the window of the quadrat, or with a right-click on its cell. It names the quadrat and what it holds. */
async function askDeleteQuadrat(cell: LagoonQuadrat) {
  const holds = quadratHolds(cell, catalog.value)
  const isStatusFalling = survey.value!.isDone && !survey.value!.isStatusByHand && filled.value <= LAGOON_QUADRATS
  const isSure = await ask({
    title: `Delete quadrat X=${cell.x}, Y=${cell.y}?`,
    text:
      `This quadrat holds:\n${holds.map((line) => `• ${line}`).join('\n')}\n\n` +
      `Its cell in the grid becomes empty again. Nothing else in the survey changes.${
        isStatusFalling
          ? `\n\nThe survey's status goes back from Done to On work, because it will have fewer than ${LAGOON_QUADRATS} quadrats.`
          : ''
      }\n\nThis cannot be undone. To get the quadrat back you have to enter it again.`,
    ok: 'Delete the quadrat',
    cancel: 'Keep the quadrat',
    tone: 'red',
  })
  return !!isSure && (await run(() => entry.deleteQuadrat(cell)))
}
function onCellMenu(event: MouseEvent, cell: LagoonQuadrat | undefined) {
  // an empty cell keeps the menu of the browser
  if (!cell) return
  event.preventDefault()
  askDeleteQuadrat(cell)
}

useEventListener(window, 'beforeunload', (event: BeforeUnloadEvent) => {
  const active = document.activeElement as HTMLElement | null
  active?.blur?.()
  if (!isUnsaved.value) return
  event.preventDefault()
  event.returnValue = ''
})
onBeforeRouteLeave(async () => {
  // the window of a quadrat lies over the whole page: this is the Back button of the browser
  if (!quadrat.value) return true
  return await run(() => entry.closeQuadrat())
})
onMounted(init)
</script>

<template>
  <div class="relative h-full bg-white text-slate-800 text-sm" :class="themeClass">
    <div class="h-full overflow-auto">
      <div :style="themeStyle" class="pb-14">
        <header class="bg-teal-900 text-white px-6 py-3 flex items-center justify-between border-b-4 border-teal-500">
          <div>
            <div class="text-base font-semibold flex items-center gap-2">
              <span class="bg-teal-500 text-white text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider"
                >Lagoon</span
              >
              NMP - Lagoon Coral Quadrats Data Entry
            </div>
            <div class="text-xs opacity-75">Quadrat method - 1 m² squares on a 17×6 grid at NR / Lagoon / 2 m</div>
          </div>
          <button
            v-if="!isBusy && !errorMsg"
            type="button"
            class="text-xs rounded px-2 py-1 font-semibold"
            :class="waitingCount ? 'bg-amber-400 text-amber-900' : 'bg-white/15 hover:bg-white/25 text-white'"
            @click="isProposalsOpen = true"
          >
            Species proposals{{ waitingCount ? ` (${waitingCount})` : '' }}
          </button>
        </header>

        <div class="p-4 space-y-4">
          <section v-if="errorMsg" class="rounded-lg border-1 border-rose-300 bg-rose-50 text-rose-700 p-3" role="alert">
            {{ errorMsg }}
            <button type="button" class="ml-3 underline" @click="init">Try again</button>
          </section>
          <section v-else-if="isBusy" class="rounded-lg border-1 border-slate-200 bg-white p-4 text-slate-600">
            Loading lagoon entry...
          </section>

          <!-- the list of surveys -->
          <section v-else-if="!survey" class="bg-white border-1 border-slate-200 rounded-lg shadow-sm">
            <div
              class="px-4 py-2 bg-teal-50 border-b border-teal-200 font-semibold text-teal-900 flex items-center justify-between"
            >
              <span>Lagoon surveys</span>
              <button
                type="button"
                class="px-3 py-1 bg-teal-600 text-white rounded text-sm hover:bg-teal-700"
                @click="openNewSurvey"
              >
                + New Survey
              </button>
            </div>
            <div class="px-4 py-3 border-b border-slate-200 grid grid-cols-12 gap-3 items-end text-xs text-slate-600">
              <div class="col-span-12 -mb-1 font-semibold">Find a previous survey:</div>
              <label class="col-span-3">From date <input v-model="find.from" type="date" name="from" class="box" /></label>
              <label class="col-span-3">To date <input v-model="find.to" type="date" name="to" class="box" /></label>
              <label class="col-span-3"
                >Sampler
                <select v-model="find.samplerId" name="find-sampler" class="box">
                  <option value="">Any sampler</option>
                  <option v-for="sampler in samplers" :key="sampler.id" :value="sampler.id">{{ sampler.name }}</option>
                </select>
              </label>
              <button
                type="button"
                class="col-span-3 px-3 py-1 border-1 border-slate-300 rounded hover:bg-slate-100"
                @click="Object.assign(find, { from: '', to: '', samplerId: '' })"
              >
                Show all
              </button>
            </div>
            <div class="overflow-x-auto">
              <table class="w-full text-xs">
                <thead class="bg-slate-50">
                  <tr class="text-slate-600 text-left">
                    <th
                      v-for="title in ['Survey ID', 'Date', 'Sampler', 'Site', 'Quadrats', 'Status', 'Notes', 'Actions']"
                      :key="title"
                      class="px-3 py-2"
                    >
                      {{ title }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="!shownSurveys.length">
                    <td colspan="8" class="px-3 py-6 text-center text-slate-400 italic">
                      {{ surveys.length ? 'No survey matches.' : 'No surveys yet - click "+ New Survey" to start.' }}
                    </td>
                  </tr>
                  <tr
                    v-for="row in shownSurveys"
                    :key="row.id"
                    class="border-b border-slate-100 hover:bg-slate-50"
                    :data-survey="row.id"
                  >
                    <td class="px-3 py-2 font-mono">
                      {{ row.id }}
                      <span v-if="row.isTest" class="bg-amber-100 text-amber-800 rounded px-1.5 py-0.5 font-sans">practice</span>
                    </td>
                    <td class="px-3 py-2">
                      <input
                        v-held="row.date"
                        type="date"
                        class="box !w-36 !mt-0"
                        title="Edit if you're entering data on a different day than the dive"
                        @change="onDate(row, $event)"
                      />
                    </td>
                    <td class="px-3 py-2">
                      <span class="text-slate-600">{{ samplersText(row) }}</span>
                      <div class="text-[10px] text-slate-400 mt-0.5">assigned per X-line</div>
                    </td>
                    <td class="px-3 py-2 text-slate-500 text-[10px] whitespace-nowrap">NR / Lagoon / 2 m</td>
                    <td class="px-3 py-2 whitespace-nowrap">
                      {{ quadratsOf[row.id]?.count ?? 0 }} / {{ LAGOON_QUADRATS }}
                      <button
                        type="button"
                        class="ml-1 px-1.5 rounded border-1 border-slate-300 bg-white hover:bg-slate-100 text-[10px]"
                        title="Who recorded each quadrat: check or correct it"
                        @click="openSamplers(row)"
                      >
                        per-quadrat
                      </button>
                    </td>
                    <td class="px-3 py-2">
                      <select
                        :value="row.isDone ? 'done' : 'on_work'"
                        class="box !mt-0 !w-28"
                        @change="
                          change(
                            row,
                            $event,
                            (value) => entry.setStatus(row, value === 'done'),
                            () => (row.isDone ? 'done' : 'on_work'),
                          )
                        "
                      >
                        <option value="on_work">On work</option>
                        <option value="done">Done</option>
                      </select>
                    </td>
                    <td class="px-3 py-2">
                      <input
                        v-held="row.notes"
                        type="text"
                        dir="auto"
                        class="box !mt-0"
                        placeholder="optional notes"
                        @change="
                          change(
                            row,
                            $event,
                            (value) => entry.setNotes(row, value),
                            () => row.notes,
                          )
                        "
                      />
                    </td>
                    <td class="px-3 py-2 whitespace-nowrap">
                      <button
                        type="button"
                        class="px-2 py-1 rounded border-1 border-teal-300 bg-teal-50 text-teal-700 hover:bg-teal-100 font-semibold disabled:opacity-50"
                        :disabled="isOperating"
                        @click="run(() => entry.openSurvey(row.id))"
                      >
                        Open survey &#9654;
                      </button>
                      <button
                        v-if="entry.canDelete(row)"
                        type="button"
                        class="ml-1 px-2 py-1 rounded border-1 border-red-300 bg-white text-red-700 hover:bg-red-50"
                        @click="askDeleteSurvey(row)"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <!-- the open survey -->
          <template v-else>
            <section
              class="bg-teal-50 border-1 border-teal-200 rounded-lg shadow-sm px-4 py-3 flex flex-wrap items-center gap-4 text-xs text-slate-600"
            >
              <button
                type="button"
                class="px-3 py-1 rounded border-1 border-teal-300 bg-white text-teal-700 hover:bg-teal-100 font-semibold"
                @click="run(entry.closeSurvey)"
              >
                &laquo; Back to surveys
              </button>
              <b class="text-sm text-teal-900">Editing survey #{{ survey.id }}</b>
              <span data-testid="lagoon-badge">
                date <span class="font-mono">{{ survey.date }}</span> &middot; sampler <b>per X-line</b> &middot; {{ filled }} /
                {{ LAGOON_QUADRATS }} quadrats &middot; status <b>{{ survey.isDone ? 'Done' : 'On work' }}</b>
              </span>
              <span v-if="survey.isTest" class="bg-amber-200 text-amber-900 rounded px-2 py-0.5 font-semibold"
                >&#9888; TEST data - will be filtered from reports</span
              >
            </section>

            <section class="bg-white border-1 border-slate-200 rounded-lg shadow-sm">
              <div class="px-4 py-2 bg-teal-50 border-b border-teal-200 text-teal-900 flex items-center justify-between gap-6">
                <b class="whitespace-nowrap">{{ filled }} of {{ LAGOON_QUADRATS }} quadrats filled</b>
                <span class="text-xs text-slate-500">
                  Click a cell to open / edit the quadrat; right-click a filled cell to delete it. Empty =
                  <span class="legend empty"></span> white &middot; Substrate only = <span class="legend substrate"></span> gray
                  &middot; Has observations = <span class="legend found"></span> teal &middot; Not complete (substrate not 100%,
                  or an observation with something missing) = <span class="legend substrate open"></span> red frame.
                </span>
              </div>
              <div class="px-4 py-3 border-b border-slate-200 bg-slate-50">
                <div class="text-xs text-slate-600 mb-1">
                  <b class="uppercase tracking-wide">Per-X-line sampler</b>
                  <span class="text-slate-400">
                    - set the sampler for each X-line; it becomes the default for every Y quadrat on that X-line. You can still
                    change the sampler on an individual quadrat if a diver switches mid-line.</span
                  >
                </div>
                <div class="flex gap-1 overflow-x-auto pb-1">
                  <label
                    v-for="x in LAGOON_X"
                    :key="x"
                    class="shrink-0 text-center text-[10px] font-bold text-slate-500"
                    style="flex: 0 0 92px"
                    >X={{ x }}
                    <select
                      :value="survey.samplersByX[x] ?? ''"
                      class="line-sampler"
                      :class="{ set: survey.samplersByX[x] }"
                      :data-line="x"
                      :title="
                        survey.samplersByX[x] ? `X=${x}: ${samplerName(survey.samplersByX[x])}` : `X=${x} has no sampler yet`
                      "
                      @change="onLineSampler(x, $event)"
                    >
                      <option value="">(not set - pick)</option>
                      <option v-for="sampler in samplerChoices(x)" :key="sampler.id" :value="sampler.id">
                        {{ sampler.name }}
                      </option>
                    </select>
                  </label>
                </div>
              </div>
              <div class="p-4 overflow-x-auto">
                <div class="grid-xy" data-testid="lagoon-grid">
                  <div class="axis">Y \ X</div>
                  <div v-for="x in LAGOON_X" :key="x" class="axis">{{ x }}</div>
                  <template v-for="y in LAGOON_Y" :key="y">
                    <div class="axis">{{ y }}</div>
                    <button
                      v-for="x in LAGOON_X"
                      :key="x"
                      type="button"
                      class="cell"
                      :class="[
                        !at(x, y) ? 'empty' : at(x, y)!.observations.length ? 'found' : 'substrate',
                        { open: at(x, y) && problemsOf(at(x, y)!).length },
                      ]"
                      :title="cellTitle(x, y)"
                      :aria-label="cellTitle(x, y)"
                      :data-cell="quadratKey(x, y)"
                      :disabled="isOperating"
                      @click="run(() => entry.openQuadrat(x, y))"
                      @contextmenu="onCellMenu($event, at(x, y))"
                    >
                      {{ cellText(at(x, y)) }}
                    </button>
                  </template>
                </div>
                <div class="mt-3 text-xs text-slate-500">
                  X = alongshore meters (south from public-area boundary). Y = seaward meters along the cross-shore tape (tape
                  origin = ~9 m offshore).
                </div>
              </div>
            </section>
          </template>
        </div>
      </div>
    </div>

    <SurveyEntryDisplayControls />

    <LagoonEntryQuadratWindow
      v-if="quadrat"
      :key="quadratKey(quadrat.x, quadrat.y)"
      :entry="entry"
      :ask="ask"
      :ask-delete="() => askDeleteQuadrat(quadrat!)"
    />
    <LagoonEntrySamplersWindow v-if="isSamplersOpen && survey" :entry="entry" @close="isSamplersOpen = false" />

    <SurveyEntryDialog v-if="newSurvey" title="Start new lagoon survey" tone="teal" width="420px" @close="newSurvey = null">
      <form id="lagoon-new-survey" class="space-y-3 text-xs text-slate-600" @submit.prevent="confirmNewSurvey">
        <label class="block"
          >Date <input v-model="newSurvey.date" data-autofocus type="date" name="date" class="box font-mono" />
        </label>
        <label class="block"
          >Notes <span class="text-slate-400">- optional; editable later too.</span>
          <textarea
            v-model="newSurvey.notes"
            name="notes"
            rows="3"
            dir="auto"
            class="box"
            placeholder="Optional survey notes"
          ></textarea>
        </label>
        <p class="text-[11px] text-slate-500">
          You will assign the sampler per X-line after the survey opens (each X-line keeps its sampler for all its Y quadrats).
        </p>
        <label class="flex items-center gap-2">
          <input v-model="newSurvey.isTest" name="isTest" type="checkbox" />
          This is practice (TEST) data: it reaches no report
        </label>
        <p v-if="newSurveyError" role="alert" class="text-red-700 font-semibold">{{ newSurveyError }}</p>
      </form>
      <template #buttons>
        <button
          type="button"
          class="px-3 py-1 border-1 border-slate-300 rounded text-sm hover:bg-slate-100"
          @click="newSurvey = null"
        >
          Cancel
        </button>
        <button
          type="submit"
          form="lagoon-new-survey"
          class="px-4 py-1 bg-teal-700 text-white rounded text-sm hover:bg-teal-800 disabled:opacity-50"
          :disabled="isOperating"
        >
          Create
        </button>
      </template>
    </SurveyEntryDialog>

    <CoralEntryProposalsWindow
      v-if="isProposalsOpen"
      :names="names"
      :ask="ask"
      :before-deciding="async () => {}"
      @decided="run(entry.reload)"
      @close="isProposalsOpen = false"
    />
    <SurveyEntryAskWindow v-if="question" :key="question.title" :question="question" @answer="answer" />
  </div>
</template>

<style scoped lang="scss">
.box {
  @apply block mt-1 w-full border-1 border-slate-300 rounded bg-white px-2 py-1 text-xs text-slate-800 font-normal;
}

.line-sampler {
  @apply block w-full border-1 border-slate-200 rounded bg-white pl-1 pr-4 py-0.5 text-[10px] text-slate-500 font-normal;
  background-position: right 0 center;

  &.set {
    @apply border-teal-400 bg-teal-50 text-teal-900 font-semibold;
  }
}

.grid-xy {
  display: grid;
  grid-template-columns: 40px repeat(17, minmax(34px, 38px));
  gap: 2px;
}

.axis {
  @apply h-[38px] flex items-center justify-center text-[10px] font-bold text-slate-500;
}

.cell {
  @apply h-[38px] rounded flex items-center justify-center text-[10px] font-medium;

  &:hover {
    outline: 2px solid #0d9488;
  }
}

.legend {
  @apply inline-block w-3 h-3 align-middle;
}

.empty {
  background: #f8fafc;
  border: 1px dashed #cbd5e1;
}

.substrate {
  background: #cbd5e1;
  border: 1px solid #94a3b8;
  color: #334155;
}

.found {
  background: #0f766e;
  border: 1px solid #115e59;
  color: #fff;
  font-weight: 700;
}

.open {
  box-shadow: inset 0 0 0 3px #dc2626;
}

.legend.open {
  box-shadow: inset 0 0 0 2px #dc2626;
}
</style>
