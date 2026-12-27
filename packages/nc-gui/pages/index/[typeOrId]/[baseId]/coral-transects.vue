<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { useAsk } from '~/composables/useAsk'
import { useCoralEntry } from '~/composables/useCoralEntry'
import type { NewCoralTransect } from '~/composables/useCoralEntry'
import { useNmpDisplay } from '~/composables/useNmpDisplay'
import { useSteadyClicks } from '~/composables/useSteadyClicks'
import { WAITING, coralSummary, isWaitingName, nameOf } from '~/utils/coralNames'
import {
  TAPE_METRES,
  coralLabel,
  coralRowGaps,
  coralRowName,
  coralStatus,
  coralWaiting,
  groupNumbers,
  groupProblem,
  isJoinable,
  isTapeDone,
  joinProblem,
  joinRows,
  leaveGroup,
  lengthReached,
  membersOf,
  metres,
  readMetres,
  recheckGroup,
  rowNumbers,
  setFrom,
  setTo,
  tapeEnd,
} from '~/utils/coralEntry'
import type { CoralProblem, CoralRow, CoralTransect } from '~/utils/coralEntry'
import { beepWarning, moveBetweenFields } from '~/utils/entryPage'
import { vHeld } from '~/utils/heldValue'

definePageMeta({
  hideHeader: true,
  hasSidebar: true,
})

const entry = useCoralEntry()
const { names, sites, transects, current, problems, isUnsaved, saveError } = entry
const { catalog, samplers, samplerName, waitingCount } = names
const { themeClass, themeStyle, settings } = useNmpDisplay()
const { question, ask, tell, answer } = useAsk()

const isBusy = ref(true)
const errorMsg = ref('')
/** A step that has to end before the next one: creating, opening, finishing */
const isOperating = ref(false)
const isProposalsOpen = ref(false)

const rows = computed(() => current.value?.rows ?? [])
const status = computed(() => (current.value ? coralStatus(current.value, catalog.value) : null))
const statusOf = (transect: CoralTransect) => coralStatus(transect, catalog.value)
const labelOf = (transect: CoralTransect) => coralLabel(transect)
const siteOf = (id: string) => sites.value.find((site) => site.id === id)
const locations = computed(() => [...new Set(sites.value.map((site) => site.location))])
/** A retired name still shows on the transect it belongs to */
const samplerChoices = (id: number | null) => samplers.value.filter((sampler) => sampler.offered || sampler.id === id)
const isDone = computed(() => isTapeDone(rows.value))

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
    tell('This did not work', (await extractSdkResponseErrorMsg(error)) || String(error))
    return false
  } finally {
    isOperating.value = false
  }
}

// ---------- the open row ----------
const openKey = ref<number | null>(null)
/** The rows ticked for the next Join */
const checked = ref(new Set<number>())
const target = ref<'from' | 'to'>('to')
/** The name just typed is not on the list: nothing else happens until the diver has decided */
const isDeciding = ref(false)
const openIndex = computed(() => rows.value.findIndex((row) => row.key === openKey.value))

const pageRef = ref<HTMLElement | null>(null)
const scrollRef = ref<HTMLElement | null>(null)
const headerRef = ref<HTMLElement | null>(null)
useSteadyClicks(pageRef)
const { height: headerHeight, width: headerWidth } = useElementSize(headerRef, undefined, { box: 'border-box' })
const { height: viewHeight } = useElementSize(scrollRef)
// on one line while the fields fit, on two when they do not: a narrow window, or large text
const isHeaderNarrow = computed(() => headerWidth.value > 0 && headerWidth.value < 900)
const span = (wide: number, narrow: number) => {
  const columns = isHeaderNarrow.value ? narrow : wide
  return { gridColumn: `span ${columns} / span ${columns}` }
}
// with large text on a small screen the header would leave no room for the rows: then it scrolls with them
const isHeaderSticky = computed(() => headerHeight.value * settings.value.scale < viewHeight.value * 0.45)
const stickyTop = computed(() => (isHeaderSticky.value ? headerHeight.value + 8 : 8))
const panelStyle = computed(() => ({
  top: `${stickyTop.value}px`,
  maxHeight: `${Math.max(240, viewHeight.value / settings.value.scale - stickyTop.value - 150)}px`,
}))

/** A value still being typed is taken before anything else is done */
function commitActiveBox() {
  const active = document.activeElement as HTMLElement | null
  if (active && pageRef.value?.contains(active)) active.blur()
}

function reveal(key: number, box?: string) {
  nextTick(() => {
    const card = scrollRef.value?.querySelector<HTMLElement>(`[data-row="${key}"]`)
    if (!card || !scrollRef.value) return
    const top = card.getBoundingClientRect().top - scrollRef.value.getBoundingClientRect().top
    const covered = (isHeaderSticky.value ? headerHeight.value : 0) * settings.value.scale + 12
    const bottom = top + card.offsetHeight * settings.value.scale
    if (top < covered || bottom > viewHeight.value - 60) scrollRef.value.scrollTop += top - covered
    if (box) card.querySelector<HTMLElement>(`[data-box="${box}"]`)?.focus({ preventScroll: true })
  })
}

/** The row is kept and marked; the window only says what is still missing (it does not stop the diver) */
const rowWarning = ref<{ row: CoralRow; gaps: string[] } | null>(null)
function warnAbout(row: CoralRow | undefined) {
  if (!row || !rows.value.includes(row)) return false
  const gaps = coralRowGaps(row)
  if (!gaps.length) return false
  rowWarning.value = { row, gaps }
  beepWarning()
  return true
}

/** What the page changed on a row is said until it was read on the open card; a row closed by the change itself still says it */
function forgetWhatWasRead(row: CoralRow | undefined) {
  if (row?.said.length && Date.now() - row.saidAt > 400) row.said = []
}

/** Closes the open row. False while a name still has to be decided. */
function leaveRow(isWarning = true) {
  commitActiveBox()
  if (isDeciding.value) return false
  const row = rows.value[openIndex.value]
  forgetWhatWasRead(row)
  openKey.value = null
  if (isWarning) warnAbout(row)
  return true
}

function openRow(row: CoralRow, isWarning = true) {
  if (row.key !== openKey.value && !leaveRow(isWarning)) return
  openKey.value = row.key
  target.value = 'to'
  row.saidAt = Date.now()
  reveal(row.key)
}

function goBackToRow() {
  const row = rowWarning.value?.row
  rowWarning.value = null
  if (row) openRow(row, false)
}

function addRow() {
  commitActiveBox()
  if (isDeciding.value) return
  const last = rows.value[rows.value.length - 1]
  if (last && last.to === null) {
    tell('The row before has no To', "Set 'To' on the current row first (type it or click a cell in the distance grid).")
    return
  }
  if (last && isDone.value) {
    tell(
      'The tape is done',
      `The tape already reaches ${metres(
        tapeEnd(rows.value),
      )} m, the end of this ${TAPE_METRES} m transect, so no row can follow.\n\nPress Finish transect: it checks the rows and marks the transect Finished.`,
    )
    return
  }
  const left = rows.value[openIndex.value]
  if (!leaveRow(false)) return
  const row = entry.addRow(last?.to ?? 0)
  openKey.value = row.key
  target.value = 'to'
  // the window about the row before has the keyboard first
  reveal(row.key, warnAbout(left) ? undefined : 'to')
}

function onRowChanged(row: CoralRow, notes: string[]) {
  const said = [...notes, recheckGroup(rows.value, row, catalog.value)].filter(Boolean)
  if (said.length) Object.assign(row, { said, saidAt: Date.now() })
  entry.changed()
}

async function askDeleteRow(row: CoralRow) {
  commitActiveBox()
  if (isDeciding.value) return
  const index = rows.value.indexOf(row)
  const next = rows.value[index + 1]
  const nextName = next ? nameOf(next, catalog.value) : ''
  const what = next
    ? `Row #${index + 2}${nextName ? ` (${nextName})` : ''} then starts at ${metres(
        row.from,
      )} m: it takes over this stretch of tape (${metres(row.from)}-${metres(row.to)} m).`
    : `It is the last row, so the transect gets shorter: it then ends at ${metres(row.from)} m.`
  const mates = row.group === null ? [] : membersOf(rows.value, row.group).filter((other) => other !== row)
  const colony =
    row.group === null
      ? ''
      : mates.length === 1
      ? `\n\nThis row is joined with row ${rowNumbers(rows.value, mates)} as colony group G${
          row.group
        }. A colony group needs 2 rows, so G${row.group} is removed too.`
      : `\n\nThis row is in colony group G${row.group}, which keeps rows ${rowNumbers(rows.value, mates)}.`
  const isSure = await ask({
    title: `Delete ${coralRowName(row, index, catalog.value)}?`,
    text: `${what}${colony}\n\nThis cannot be undone.`,
    ok: 'Delete row',
    cancel: 'Keep the row',
    tone: 'red',
  })
  if (!isSure) return
  openKey.value = null
  checked.value.delete(row.key)
  entry.deleteRow(row)
}

// ---------- From and To ----------
async function onDistance(index: number, field: 'from' | 'to', event: Event) {
  const box = event.target as HTMLInputElement
  const row = rows.value[index]
  const typed = box.value.trim()
  const restore = () => (box.value = row[field] === null ? '' : metres(row[field]))
  let value = readMetres(typed)
  restore()
  if (!typed) return
  if (Number.isNaN(value)) {
    tell(
      `"${typed}" is not a distance on the tape`,
      `${
        field === 'from' ? 'From' : 'To'
      } was not changed.\n\nType metres with a point or a comma, to the cm: for example 5, 5.00, 4.81 or 4,81.`,
    )
    return
  }
  // the end of metre 4-5 was once shown as "100", and is still typed as 4.100
  const hundred = field === 'to' && /^(\d+)[.,]100$/.exec(typed)
  if (hundred) {
    const whole = Number(hundred[1]) + 1
    const isWhole = await ask({
      title: `You typed ${typed}`,
      text: `That is ${metres(value)} m on the tape (${
        hundred[1]
      } m and 10 cm).\n\nDid you mean ${whole}.00 m, the end of metre ${
        hundred[1]
      }-${whole}? For a whole metre type just ${whole}.`,
      ok: `${whole}.00 m`,
      cancel: `${metres(value)} m`,
    })
    if (isWhole) value = whole
  }
  setDistance(row, field, value)
  restore()
}

function setDistance(row: CoralRow, field: 'from' | 'to', value: number) {
  const index = rows.value.indexOf(row)
  if (index < 0) return
  const next = rows.value[index + 1]
  const refusal =
    field === 'from' ? setFrom(rows.value, index, value) : setTo(rows.value, index, value, next && nameOf(next, catalog.value))
  if (refusal) tell(`${field === 'from' ? 'From' : 'To'} was not changed`, refusal)
  else entry.changed()
}
const onPick = (value: number) => setDistance(rows.value[openIndex.value], target.value, value)

// ---------- join ----------
const chosen = computed(() => rows.value.filter((row) => checked.value.has(row.key) && isJoinable(row)))
const joinRefusal = computed(() => joinProblem(chosen.value, catalog.value))
function toggleJoin(row: CoralRow) {
  if (!checked.value.delete(row.key)) checked.value.add(row.key)
}
function join() {
  joinRows(rows.value, chosen.value)
  checked.value.clear()
  entry.changed()
}
function removeFromColony(row: CoralRow) {
  Object.assign(row, { said: [leaveGroup(rows.value, row)], saidAt: Date.now() })
  entry.changed()
}
const colonyProblem = (row: CoralRow) => (row.group === null ? '' : groupProblem(rows.value, row.group, catalog.value))

// ---------- the header ----------
const samplerRef = ref<HTMLSelectElement | null>(null)
const dateRef = ref<HTMLInputElement | null>(null)
const siteRef = ref<HTMLSelectElement | null>(null)

function setSampler(event: Event) {
  current.value!.samplerId = Number((event.target as HTMLSelectElement).value) || null
  entry.changed()
}
function setNotes(event: Event) {
  current.value!.notes = (event.target as HTMLTextAreaElement).value
  entry.changed()
}

/** The number belongs to a site and a year: at another one the transect gets the next number there */
async function moveTo(siteId: string, date: string) {
  const transect = current.value!
  if (siteId === transect.siteId && date.slice(0, 4) === transect.date.slice(0, 4)) {
    transect.date = date
    entry.changed()
    return true
  }
  const isSure = await ask({
    title: `Move ${labelOf(transect)}?`,
    text: `The transect numbers are counted per site and year. This transect then gets the next number of ${siteId} in ${date.slice(
      0,
      4,
    )}, and keeps its rows.${siteOf(transect.siteId)?.isTest && !siteOf(siteId)?.isTest ? ' It is real data from then on.' : ''}`,
    ok: 'Move the transect',
    cancel: 'Leave it as it is',
  })
  return !!isSure && (await run(() => entry.moveTransect(siteId, date)))
}
async function onDate(event: Event) {
  const box = event.target as HTMLInputElement
  if (!box.value || !(await moveTo(current.value!.siteId, box.value))) box.value = current.value!.date
}
async function onSite(event: Event) {
  const box = event.target as HTMLSelectElement
  if (!(await moveTo(box.value, current.value!.date))) box.value = current.value!.siteId
}
async function onLocation(event: Event) {
  const box = event.target as HTMLSelectElement
  const first = sites.value.find((site) => site.location === box.value)!
  if (!(await moveTo(first.id, current.value!.date))) box.value = siteOf(current.value!.siteId)?.location ?? ''
}

// ---------- the list of transects ----------
const today = () => {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10)
}
const newTransect = ref<(NewCoralTransect & { location: string }) | null>(null)
const newTransectError = ref('')
function openNewTransect() {
  const last = transects.value[0]
  newTransectError.value = ''
  newTransect.value = {
    date: today(),
    location: '',
    siteId: '',
    samplerId: last && samplerChoices(null).some(({ id }) => id === last.samplerId) ? last.samplerId : null,
    notes: '',
    isTest: false,
  }
}
async function confirmNewTransect() {
  const values = newTransect.value!
  newTransectError.value = !values.date ? 'Fill in the date first.' : !values.siteId ? 'Pick the site first.' : ''
  if (newTransectError.value || isOperating.value) return
  isOperating.value = true
  try {
    await entry.createTransect(values)
    newTransect.value = null
    openKey.value = null
    checked.value.clear()
  } catch (error: any) {
    newTransectError.value = await extractSdkResponseErrorMsg(error)
  } finally {
    isOperating.value = false
  }
}

const openTransect = (id: number) =>
  run(async () => {
    openKey.value = null
    checked.value.clear()
    await entry.open(id)
  })

async function backToTransects() {
  if (leaveRow(false)) await run(entry.close)
}

async function askDeleteTransect(transect: CoralTransect) {
  const isSure = await ask({
    title: `Delete transect ${labelOf(transect)}?`,
    text: `${transect.rows.length} row${transect.rows.length === 1 ? ' is' : 's are'} deleted with it. This cannot be undone.`,
    ok: 'Delete transect',
    cancel: 'Keep it',
    tone: 'red',
  })
  if (isSure) await run(() => entry.deleteTransect(transect))
}

// ---------- finish ----------
const finishWindow = ref<{ mode: 'problems' | 'done'; said: string[] } | null>(null)
const waiting = computed(() => coralWaiting(rows.value, catalog.value))

async function finishTransect() {
  const left = rows.value[openIndex.value]
  if (!leaveRow(false)) return
  const said = left?.said.length ? [`Row #${rows.value.indexOf(left) + 1}: ${left.said.join(' ')}`] : []
  if (current.value!.finished) finishWindow.value = { mode: 'done', said }
  else if (problems.value.length) finishWindow.value = { mode: 'problems', said }
  else await completeFinish(said)
}
async function completeFinish(said: string[] = []) {
  if (await run(entry.finish)) finishWindow.value = { mode: 'done', said }
}
function goTo(problem: CoralProblem) {
  finishWindow.value = null
  if (problem.row !== undefined) openRow(rows.value[problem.row])
  else nextTick(() => ({ date: dateRef, site: siteRef, sampler: samplerRef }[problem.field!]?.value?.focus()))
}
async function startNext() {
  const { date, siteId, samplerId, isTest } = current.value!
  finishWindow.value = null
  await run(async () => {
    openKey.value = null
    checked.value.clear()
    await entry.createTransect({ date, siteId, samplerId, notes: '', isTest })
  })
  if (scrollRef.value) scrollRef.value.scrollTop = 0
}

async function saveBeforeDeciding() {
  if (!leaveRow(false)) throw new Error('Decide the name you just typed first.')
  await entry.flush()
}

useEventListener(document, 'keydown', (event: KeyboardEvent) => {
  if (event.key !== 'Escape' || event.defaultPrevented || openIndex.value < 0 || document.querySelector('[aria-modal]')) return
  leaveRow()
})
useEventListener(window, 'beforeunload', (event: BeforeUnloadEvent) => {
  commitActiveBox()
  if (!isUnsaved.value) return
  event.preventDefault()
  event.returnValue = ''
})
onBeforeRouteLeave(async () => {
  commitActiveBox()
  return await run(entry.flush)
})
onMounted(init)
</script>

<template>
  <div
    ref="pageRef"
    class="relative h-screen bg-white text-slate-800 text-sm"
    :class="themeClass"
    style="--entry-accent: #2563eb"
  >
    <div ref="scrollRef" class="h-full overflow-auto">
      <div :style="themeStyle" class="pb-14">
        <header class="bg-[#1e3a8a] text-white px-6 py-3 flex items-center justify-between border-b-4 border-[#3b82f6]">
          <div>
            <div class="text-base font-semibold flex items-center gap-2">
              <span class="bg-[#3b82f6] text-white text-[10px] font-bold px-2 py-0.5 rounded uppercase tracking-wider"
                >Transect</span
              >
              NMP - Coral Transect Data Entry
            </div>
            <div class="text-xs opacity-75">Line transect method - 10 m tape, 1 cm precision, one observation per segment</div>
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

        <div class="p-4">
          <section v-if="errorMsg" class="rounded-lg border-1 border-rose-300 bg-rose-50 text-rose-700 p-3" role="alert">
            {{ errorMsg }}
            <button type="button" class="ml-3 underline" @click="init">Try again</button>
          </section>
          <section v-else-if="isBusy" class="rounded-lg border-1 border-slate-200 bg-white p-4 text-slate-600">
            Loading coral entry...
          </section>

          <!-- the list of transects -->
          <section v-else-if="!current" class="bg-white border-1 border-slate-200 rounded-lg shadow-sm">
            <div
              class="px-4 py-2 bg-[#eff6ff] border-b border-[#bfdbfe] font-semibold text-[#1e3a8a] flex items-center justify-between"
            >
              <span>Coral transects</span>
              <button
                type="button"
                class="px-3 py-1 bg-[#2563eb] text-white rounded text-sm hover:bg-[#1d4ed8]"
                @click="openNewTransect"
              >
                + New transect
              </button>
            </div>
            <div class="p-3 overflow-x-auto">
              <table class="w-full text-xs">
                <thead>
                  <tr class="text-left text-slate-500 border-b border-slate-200">
                    <th
                      v-for="title in [
                        'Date',
                        'Site',
                        'Depth',
                        'Transect ID',
                        'Transect #',
                        'Sampler',
                        'Rows',
                        'Length',
                        'Status',
                        '',
                      ]"
                      :key="title"
                      class="px-2 py-1"
                    >
                      {{ title }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-if="!transects.length">
                    <td colspan="10" class="px-2 py-6 text-center text-slate-400 italic">
                      No transects yet - click "+ New transect".
                    </td>
                  </tr>
                  <tr
                    v-for="transect in transects"
                    :key="transect.id"
                    class="border-b border-slate-100 hover:bg-slate-50"
                    :data-transect="labelOf(transect)"
                  >
                    <td class="px-2 py-1 font-mono">{{ transect.date }}</td>
                    <td class="px-2 py-1">{{ transect.siteId }}</td>
                    <td class="px-2 py-1">{{ transect.depth }}</td>
                    <td class="px-2 py-1 font-mono">{{ labelOf(transect) }}</td>
                    <td class="px-2 py-1">
                      #{{ transect.number }}
                      <span v-if="transect.isTest" class="bg-amber-100 text-amber-800 rounded px-1.5 py-0.5">practice</span>
                    </td>
                    <td class="px-2 py-1">{{ samplerName(transect.samplerId) }}</td>
                    <td class="px-2 py-1">{{ transect.rows.length }}</td>
                    <td class="px-2 py-1 font-mono">{{ metres(lengthReached(transect.rows)) }} m</td>
                    <td class="px-2 py-1">
                      <span class="status" :class="statusOf(transect).kind">{{ statusOf(transect).text }}</span>
                    </td>
                    <td class="px-2 py-1 whitespace-nowrap text-right">
                      <button
                        v-if="entry.canDelete(transect)"
                        type="button"
                        class="mr-1 px-2 py-0.5 rounded border-1 border-red-300 bg-white text-red-700 text-xs hover:bg-red-50"
                        @click="askDeleteTransect(transect)"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        class="px-2 py-0.5 rounded border-1 border-[#93c5fd] bg-[#eff6ff] text-[#1d4ed8] hover:bg-[#dbeafe] text-xs font-semibold disabled:opacity-50"
                        :disabled="isOperating"
                        @click="openTransect(transect.id)"
                      >
                        Open &raquo;
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <!-- the open transect -->
          <fieldset v-else :disabled="isOperating" class="min-w-0">
            <section
              ref="headerRef"
              class="bg-white border-1 border-slate-200 rounded-lg shadow-sm"
              :class="{ 'sticky top-0 z-20': isHeaderSticky }"
            >
              <div class="px-4 py-2 bg-[#eff6ff] border-b border-[#bfdbfe] font-semibold text-[#1e3a8a] flex items-center gap-3">
                <button
                  type="button"
                  class="px-3 py-1 rounded border-1 border-[#93c5fd] bg-white text-[#1d4ed8] hover:bg-[#dbeafe] text-xs"
                  @click="backToTransects"
                >
                  &laquo; Back to transects
                </button>
                <span
                  >Transect header -
                  <span class="font-mono" data-testid="coral-transect-label">{{ labelOf(current) }}</span></span
                >
                <span v-if="saveError" role="alert" class="ml-auto text-xs text-red-700">
                  Not saved: {{ saveError }}
                  <button type="button" class="underline" @click="run(entry.flush)">Try again</button>
                </span>
                <span v-else class="ml-auto text-xs font-normal text-slate-500" data-testid="coral-save-state">{{
                  isUnsaved ? 'Saving…' : 'Saved as you type'
                }}</span>
              </div>
              <div class="p-3 grid grid-cols-12 gap-3">
                <label class="header-label" :style="span(2, 3)"
                  >Date
                  <input ref="dateRef" v-held="current.date" type="date" name="date" class="header-box" @change="onDate" />
                </label>
                <label class="header-label" :style="span(1, 3)"
                  >Location
                  <select :value="siteOf(current.siteId)?.location" name="location" class="header-box" @change="onLocation">
                    <option v-for="location in locations" :key="location">{{ location }}</option>
                  </select>
                </label>
                <label class="header-label" :style="span(2, 3)"
                  >Site
                  <select ref="siteRef" :value="current.siteId" name="site" class="header-box" @change="onSite">
                    <option
                      v-for="site in sites.filter(({ location }) => location === siteOf(current!.siteId)?.location)"
                      :key="site.id"
                    >
                      {{ site.id }}
                    </option>
                  </select>
                </label>
                <label class="header-label" :style="span(1, 3)"
                  >Depth (m)
                  <input :value="current.depth" type="text" class="header-box bg-slate-50" disabled />
                </label>
                <label class="header-label" :style="span(2, 4)"
                  >Sampler
                  <select
                    ref="samplerRef"
                    :value="current.samplerId ?? ''"
                    name="sampler"
                    class="header-box"
                    @change="setSampler"
                  >
                    <option value="">- pick -</option>
                    <option v-for="sampler in samplerChoices(current.samplerId)" :key="sampler.id" :value="sampler.id">
                      {{ sampler.name }}
                    </option>
                  </select>
                </label>
                <label
                  class="header-label whitespace-nowrap"
                  :style="span(1, 2)"
                  title="The number of this transect at this site in this year. The system gives it, in the order of entry."
                  >Transect #
                  <input :value="current.number" type="text" class="header-box bg-slate-50" disabled />
                </label>
                <div class="header-label whitespace-nowrap" :style="span(1, 3)">
                  Total length
                  <div
                    class="header-box font-mono text-center font-bold whitespace-nowrap !px-0"
                    :class="isDone ? '!bg-green-100 !text-green-800' : '!bg-red-100 !text-red-800'"
                    data-testid="coral-length"
                  >
                    {{ metres(lengthReached(rows)) }} m
                  </div>
                </div>
                <div class="header-label" :style="span(2, 3)">
                  Status
                  <div class="status !block mt-1 text-center !py-1.5" :class="status!.kind" data-testid="coral-status">
                    {{ status!.text }}
                  </div>
                </div>
                <label class="col-span-12 header-label"
                  >Transect notes
                  <textarea
                    v-held="current.notes"
                    name="notes"
                    rows="1"
                    dir="auto"
                    class="header-box"
                    placeholder="Optional - general notes for this transect"
                    @input="setNotes"
                  ></textarea>
                </label>
                <div
                  v-if="current.isTest"
                  class="col-span-12 bg-amber-200 text-amber-900 text-xs font-semibold px-3 py-2 rounded"
                >
                  &#9888; TEST data - will be filtered from reports
                </div>
              </div>
              <!-- inside the header, so it is in view while the rows are ticked -->
              <div
                class="border-t px-3 py-2 flex items-center gap-3 text-xs rounded-b-lg"
                :class="chosen.length ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-slate-50'"
                data-testid="join-bar"
              >
                <template v-if="!chosen.length">
                  <span class="text-slate-500"
                    ><b>Join:</b> tick the boxes on the left of any Stony / Soft / Dead coral rows that are one split colony, then
                    click Join.</span
                  >
                  <button type="button" class="ml-auto px-3 py-1 rounded font-semibold bg-slate-200 text-slate-400" disabled>
                    Join
                  </button>
                </template>
                <template v-else>
                  <span class="text-red-700 font-semibold">! Join pending</span>
                  <span class="text-red-900">
                    {{ chosen.length }} row{{ chosen.length === 1 ? '' : 's' }} selected ({{ rowNumbers(rows, chosen) }})
                    <b v-if="joinRefusal" class="ml-2 text-red-700">- {{ joinRefusal }}</b>
                  </span>
                  <button
                    type="button"
                    class="ml-auto px-3 py-1 rounded font-semibold"
                    :class="
                      joinRefusal ? 'bg-slate-200 text-slate-400 cursor-not-allowed' : 'bg-red-600 text-white hover:bg-red-700'
                    "
                    :disabled="!!joinRefusal"
                    @click="join"
                  >
                    Join {{ chosen.length }} row{{ chosen.length === 1 ? '' : 's' }}
                  </button>
                  <button
                    type="button"
                    class="px-3 py-1 rounded border-1 border-slate-300 bg-white hover:bg-slate-50"
                    @click="checked.clear()"
                  >
                    Clear
                  </button>
                </template>
              </div>
            </section>

            <div class="grid grid-cols-12 gap-4 mt-4 items-start">
              <section class="col-span-9 bg-white border-1 border-slate-200 rounded-lg shadow-sm" style="margin-bottom: 40vh">
                <div
                  class="px-4 py-2 bg-[#eff6ff] border-b border-[#bfdbfe] font-semibold text-[#1e3a8a] flex items-center justify-between"
                >
                  <span>Observations along the tape</span>
                  <span class="text-xs font-normal text-slate-500" data-testid="coral-count"
                    >{{ rows.length }} rows &middot; {{ groupNumbers(rows).length }} colony groups</span
                  >
                </div>
                <div v-if="!rows.length" class="px-4 py-6 text-center text-slate-400 italic">
                  No observations yet. Click "+ Add Row" to start the first segment of the tape (From = 0.00 m).
                </div>
                <div v-else class="p-3 space-y-3">
                  <template v-for="(row, index) in rows" :key="row.key">
                    <!-- the open row -->
                    <div
                      v-if="row.key === openKey"
                      class="open-row rounded-lg border-1 border-slate-300 bg-white p-3"
                      :data-row="row.key"
                      data-testid="coral-open-row"
                      @keydown="moveBetweenFields"
                    >
                      <div class="flex flex-wrap items-center gap-3 mb-2">
                        <span class="font-bold text-slate-700 text-base leading-tight">Row #{{ index + 1 }}</span>
                        <label
                          v-if="isJoinable(row)"
                          class="inline-flex items-center gap-1 cursor-pointer text-xs text-slate-600"
                        >
                          <input type="checkbox" :checked="checked.has(row.key)" @change="toggleJoin(row)" />
                          Join
                        </label>
                        <template v-if="row.group !== null">
                          <span
                            class="group-badge"
                            :title="`Linked colony group: rows ${rowNumbers(
                              rows,
                              membersOf(rows, row.group),
                            )} are one split colony`"
                            >G{{ row.group }}</span
                          >
                          <button
                            type="button"
                            class="px-2 py-0.5 rounded border-1 border-slate-400 bg-white text-xs hover:bg-slate-100"
                            @click="removeFromColony(row)"
                          >
                            Remove from colony
                          </button>
                        </template>
                        <button
                          type="button"
                          class="ml-auto px-3 py-1 rounded border-1 border-slate-400 bg-white text-xs font-semibold hover:bg-slate-100"
                          title="Close this row - it stays saved. The Escape key does the same."
                          @click="leaveRow()"
                        >
                          Close &#9650;
                        </button>
                      </div>
                      <div v-if="row.said.length" class="said mb-2" role="status">
                        <div v-for="line in row.said" :key="line">{{ line }}</div>
                      </div>
                      <CoralEntryObservationFields
                        :row="row"
                        :rows="rows"
                        :parent-id="current.id"
                        :names="names"
                        :ask="ask"
                        @changed="onRowChanged(row, $event)"
                        @deciding="isDeciding = $event"
                      >
                        <template #lead>
                          <label
                            v-for="field in (['from', 'to'] as const)"
                            :key="field"
                            class="col-span-2 field-label"
                            :title="`Type ${
                              field === 'from' ? 'From' : 'To'
                            }, or click here and then a cell in the distance grid.`"
                            >{{ field === 'from' ? 'From' : 'To' }} (m) <span class="hint">- type or grid</span>
                            <input
                              v-held="row[field] === null ? '' : metres(row[field])"
                              type="text"
                              inputmode="decimal"
                              autocomplete="off"
                              :data-box="field"
                              :placeholder="field === 'to' ? 'e.g. 1.50' : ''"
                              class="field-box font-mono"
                              :class="{
                                'bound': target === field,
                                '!border-red-400': row[field] === null,
                              }"
                              @focus="target = field"
                              @change="onDistance(index, field, $event)"
                            />
                          </label>
                          <div class="col-span-1 field-label">
                            Total
                            <div class="font-mono text-slate-700 text-sm py-1 normal-case">
                              {{ row.to === null ? '-' : `${Math.round((row.to - row.from) * 100)} cm` }}
                            </div>
                          </div>
                        </template>
                      </CoralEntryObservationFields>
                      <div class="mt-3 pt-2 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs">
                        <span v-if="coralRowGaps(row).length" class="text-red-700 font-semibold"
                          >Still missing: {{ coralRowGaps(row).join(', ') }}</span
                        >
                        <span v-else class="text-green-700">Complete</span>
                        <button
                          v-if="index === rows.length - 1 && !isDone"
                          type="button"
                          class="px-2 py-0.5 rounded border-1 border-[#2563eb] bg-white text-[#1e40af] font-semibold hover:bg-[#eff6ff]"
                          title="The same as + Add Row under the rows: a new row that starts where this one ends"
                          @click="addRow"
                        >
                          + Next row
                        </button>
                        <span v-if="colonyProblem(row)" class="text-red-700 font-semibold">
                          Colony group G{{ row.group }} (rows {{ rowNumbers(rows, membersOf(rows, row.group!)) }}):
                          {{ colonyProblem(row) }} - fix it, or press Remove from colony (top of this row)
                        </span>
                        <button
                          type="button"
                          class="ml-auto px-2 py-0.5 rounded border-1 border-red-300 bg-white text-red-700 hover:bg-red-50"
                          @click="askDeleteRow(row)"
                        >
                          Delete row
                        </button>
                      </div>
                    </div>

                    <!-- a closed line -->
                    <div
                      v-else
                      role="button"
                      tabindex="0"
                      :data-row="row.key"
                      data-testid="coral-closed-row"
                      class="rounded-lg border-1 border-slate-200 bg-slate-50 px-3 py-2 flex flex-wrap items-center gap-2 cursor-pointer hover:bg-slate-100 text-xs"
                      :class="{ 'row-gap': coralRowGaps(row).length || colonyProblem(row) }"
                      @click="openRow(row)"
                      @keydown.enter.self.prevent="openRow(row)"
                      @keydown.space.self.prevent="openRow(row)"
                    >
                      <span class="w-5 text-center" @click.stop>
                        <input
                          v-if="isJoinable(row)"
                          type="checkbox"
                          :checked="checked.has(row.key)"
                          title="Tick to include in next Join"
                          :aria-label="`Join row ${index + 1}`"
                          @change="toggleJoin(row)"
                        />
                        <span v-else class="text-slate-300" title="Only Stony/Soft/Dead coral rows can be joined">&middot;</span>
                      </span>
                      <b class="text-slate-500 w-6">#{{ index + 1 }}</b>
                      <span class="font-mono text-slate-500 whitespace-nowrap"
                        >{{ metres(row.from) }}-{{ metres(row.to) }} m</span
                      >
                      <span v-if="row.category" class="tag bg-[#dbeafe] text-[#1e40af]">{{ row.category }}</span>
                      <span v-if="row.typeId" class="font-medium"
                        >{{ nameOf(row, catalog) }} <i v-if="row.species">{{ row.species }}</i></span
                      >
                      <i v-else class="text-red-500">empty observation</i>
                      <span v-if="isWaitingName(row, catalog)" class="tag bg-amber-100 text-amber-800">{{ WAITING }}</span>
                      <span class="text-slate-500 flex-1 truncate">{{
                        coralSummary(row, row.group === null ? '' : `G${row.group}`)
                      }}</span>
                      <span v-if="coralRowGaps(row).length" class="tag bg-red-100 text-red-800"
                        >missing: {{ coralRowGaps(row).join(', ') }}</span
                      >
                      <span v-if="colonyProblem(row)" class="tag bg-red-100 text-red-800"
                        >colony G{{ row.group }}: {{ colonyProblem(row) }}</span
                      >
                      <span v-if="row.speciesPending" class="tag bg-amber-100 text-amber-800">species pending</span>
                      <span class="text-[10px] text-slate-400 uppercase tracking-wide whitespace-nowrap"
                        >click to expand &darr;</span
                      >
                      <span v-if="row.said.length" class="said w-full" role="status">{{ row.said.join(' ') }}</span>
                    </div>
                  </template>
                </div>
                <div class="px-4 py-3 border-t border-slate-200 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    class="px-3 py-1 bg-[#2563eb] text-white rounded text-sm hover:bg-[#1d4ed8]"
                    @click="addRow"
                  >
                    + Add Row
                  </button>
                  <button
                    type="button"
                    class="px-3 py-1 bg-green-600 text-white rounded text-sm font-semibold hover:bg-green-700"
                    :class="{ 'ring-3 ring-amber-400': status!.kind === 'ready' }"
                    @click="finishTransect"
                  >
                    &#10003; Finish transect
                  </button>
                  <span
                    class="ml-1 text-xs"
                    :class="status!.kind === 'ready' ? 'text-amber-900 font-semibold' : 'text-slate-500'"
                  >
                    <template v-if="status!.kind === 'ready'"
                      >The tape reaches 10 m - press <b>Finish transect</b>: it checks the rows.</template
                    >
                    <template v-else-if="status!.kind === 'open'"
                      >This transect is finished with things still open - press <b>Finish transect</b> to see them.</template
                    >
                    <template v-else-if="status!.kind === 'done'"
                      >This transect is finished. A change takes the Finished away - then press
                      <b>Finish transect</b> again.</template
                    >
                    <template v-else
                      >A new row starts where the row before it ends. When the tape is done, press
                      <b>Finish transect</b>.</template
                    >
                  </span>
                </div>
              </section>

              <CoralEntryDistanceGrid
                class="col-span-3 sticky overflow-y-auto overflow-x-hidden"
                :style="panelStyle"
                :rows="rows"
                :index="openIndex"
                :target="target"
                @pick="onPick"
              />
            </div>
          </fieldset>
        </div>
      </div>
    </div>

    <SurveyEntryDisplayControls />

    <SurveyEntryDialog v-if="newTransect" title="Start new coral transect" tone="blue" @close="newTransect = null">
      <form id="coral-new-transect" class="grid grid-cols-2 gap-3 text-xs text-slate-600" @submit.prevent="confirmNewTransect">
        <label
          >Date
          <input v-model="newTransect.date" name="date" type="date" class="header-box" />
        </label>
        <label
          >Location
          <select
            v-model="newTransect.location"
            name="location"
            data-autofocus
            class="header-box"
            @change="newTransect.siteId = ''"
          >
            <option value="">- pick -</option>
            <option v-for="location in locations" :key="location">{{ location }}</option>
          </select>
        </label>
        <label
          >Site
          <select v-model="newTransect.siteId" name="site" class="header-box" :disabled="!newTransect.location">
            <option value="">{{ newTransect.location ? '- pick -' : '- pick location first -' }}</option>
            <option v-for="site in sites.filter(({ location }) => location === newTransect!.location)" :key="site.id">
              {{ site.id }}
            </option>
          </select>
        </label>
        <label
          >Depth (m)
          <input :value="siteOf(newTransect.siteId)?.depth" type="text" class="header-box bg-slate-50" disabled />
        </label>
        <label class="col-span-2"
          >Sampler
          <select v-model="newTransect.samplerId" name="sampler" class="header-box">
            <option :value="null">- pick -</option>
            <option v-for="sampler in samplerChoices(null)" :key="sampler.id" :value="sampler.id">{{ sampler.name }}</option>
          </select>
        </label>
        <label class="col-span-2"
          >Transect notes
          <textarea v-model="newTransect.notes" name="notes" rows="2" dir="auto" class="header-box"></textarea>
        </label>
        <p class="col-span-2">The system gives the transect number: the next one of the site and year, in the order of entry.</p>
        <label
          class="col-span-2 flex items-center gap-2"
          :title="
            siteOf(newTransect.siteId)?.isTest ? 'The site TEST is always practice. Pick another site to untick it.' : undefined
          "
        >
          <input
            type="checkbox"
            name="isTest"
            :checked="newTransect.isTest || siteOf(newTransect.siteId)?.isTest"
            :disabled="siteOf(newTransect.siteId)?.isTest"
            @change="newTransect.isTest = ($event.target as HTMLInputElement).checked"
          />
          This is practice (TEST) data: it reaches no report and takes no real number
        </label>
        <p v-if="newTransectError" role="alert" class="col-span-2 text-red-700 font-semibold">{{ newTransectError }}</p>
      </form>
      <template #buttons>
        <button type="button" class="btn-plain" @click="newTransect = null">Cancel</button>
        <button type="submit" form="coral-new-transect" class="btn-main bg-[#1d4ed8] hover:bg-[#1e40af]" :disabled="isOperating">
          Create
        </button>
      </template>
    </SurveyEntryDialog>

    <SurveyEntryDialog
      v-if="rowWarning"
      :title="`Row #${rows.indexOf(rowWarning.row) + 1} is not complete`"
      tone="red"
      role="alertdialog"
      @close="rowWarning = null"
    >
      <p class="mb-2">{{ coralRowName(rowWarning.row, rows.indexOf(rowWarning.row), catalog) }} has no:</p>
      <ul class="list-disc pl-5 text-red-700 font-semibold space-y-0.5">
        <li v-for="gap in rowWarning.gaps" :key="gap">{{ gap }}</li>
      </ul>
      <p class="mt-3 text-xs text-slate-500">
        The row is kept, and marked in red in the list. Fill it in now or later - Finish transect lists it again.
      </p>
      <template #buttons>
        <button type="button" class="btn-plain" @click="goBackToRow">
          Go back to row #{{ rows.indexOf(rowWarning.row) + 1 }}
        </button>
        <button type="button" data-autofocus class="btn-main bg-red-600 hover:bg-red-700" @click="rowWarning = null">OK</button>
      </template>
    </SurveyEntryDialog>

    <SurveyEntryDialog
      v-if="finishWindow && current"
      :key="finishWindow.mode"
      :title="
        finishWindow.mode === 'done'
          ? `Transect finished${
              problems.length ? ` - ${problems.length} thing${problems.length === 1 ? '' : 's'} still open` : ''
            }`
          : `Before you finish: ${problems.length} thing${problems.length === 1 ? ' is' : 's are'} still open`
      "
      tone="green"
      width="680px"
      @close="finishWindow = null"
    >
      <p v-if="finishWindow.mode === 'done'" class="font-semibold mb-2">
        {{ current.siteId }}, {{ current.date }}, transect {{ current.number }} is finished.
      </p>
      <p v-else-if="!rows.length" class="mb-2">There are no rows yet, so there is nothing to finish: add the rows first.</p>
      <p v-else class="mb-2">
        Fix {{ problems.length === 1 ? 'it' : 'them' }} now (Go to opens the row), or finish anyway - the transect is then
        finished as it is, and {{ problems.length === 1 ? 'this stays' : 'these stay' }} listed.
      </p>
      <ul v-if="problems.length" class="space-y-1.5 mb-2 max-h-[45vh] overflow-y-auto">
        <li
          v-for="problem in problems"
          :key="problem.text"
          class="flex items-start gap-2 border-1 border-red-200 bg-red-50 rounded px-2 py-1.5"
        >
          <span class="flex-1 text-red-900">{{ problem.text }}</span>
          <button
            v-if="problem.row !== undefined || problem.field"
            type="button"
            class="shrink-0 px-2 py-0.5 rounded border-1 border-slate-400 bg-white text-slate-800 text-xs font-semibold hover:bg-slate-100"
            @click="goTo(problem)"
          >
            Go to {{ problem.row === undefined ? 'it' : `row #${problem.row + 1}` }}
          </button>
        </li>
      </ul>
      <div v-if="finishWindow.said.length" class="said mb-2">
        <b>Changed by the page as the row was closed:</b>
        <div v-for="line in finishWindow.said" :key="line">{{ line }}</div>
      </div>
      <div v-if="waiting.length" class="said mb-2">
        <b>Waiting for approval: {{ waiting.join('; ') }}</b>
        <div>Nothing to fix here - the NMP representative / specialist decides {{ waiting.length === 1 ? 'it' : 'them' }}.</div>
      </div>
      <p v-if="finishWindow.mode === 'done'">
        <b>Start the next transect</b> keeps the date, location, site, depth and sampler, and gives the next number. Or stay: the
        status reads {{ status!.text }} until something is changed.
      </p>
      <template #buttons>
        <template v-if="finishWindow.mode === 'done'">
          <button type="button" data-autofocus class="btn-plain" @click="finishWindow = null">Stay on this transect</button>
          <button
            type="button"
            class="btn-plain"
            @click="
              () => {
                finishWindow = null
                backToTransects()
              }
            "
          >
            Back to transects
          </button>
          <button type="button" class="btn-main bg-green-600 hover:bg-green-700" @click="startNext">
            Start the next transect
          </button>
        </template>
        <template v-else>
          <button type="button" data-autofocus class="btn-plain" @click="finishWindow = null">
            {{ rows.length ? 'Go back and fix' : 'Go back' }}
          </button>
          <button
            v-if="rows.length"
            type="button"
            class="btn-main bg-green-600 hover:bg-green-700"
            :disabled="isOperating"
            @click="completeFinish()"
          >
            Finish anyway
          </button>
        </template>
      </template>
    </SurveyEntryDialog>

    <CoralEntryProposalsWindow
      v-if="isProposalsOpen"
      :names="names"
      :ask="ask"
      :before-deciding="saveBeforeDeciding"
      @decided="run(entry.reload)"
      @close="isProposalsOpen = false"
    />
    <SurveyEntryAskWindow v-if="question" :key="question.title" :question="question" @answer="answer" />
  </div>
</template>

<style scoped lang="scss">
.header-label {
  @apply block text-xs font-medium text-slate-600;
}

.header-box {
  @apply block mt-1 w-full border-1 border-slate-300 rounded px-2 py-1 text-sm text-slate-800 font-normal;
}

select.header-box {
  @apply pr-6;
}

.status {
  @apply inline-block text-xs px-2 py-0.5 rounded font-semibold whitespace-nowrap;

  &.progress {
    @apply bg-red-100 text-red-800;
  }

  &.ready,
  &.open {
    @apply bg-amber-300 text-amber-900;
  }

  &.done {
    @apply bg-green-700 text-white;
  }
}

.open-row:focus-within {
  border-color: #fbbf24;
  box-shadow: 0 0 0 2px #fde68a;
}

.bound {
  border-color: #fbbf24;
  box-shadow: 0 0 0 2px #fde68a;
}

.row-gap {
  border-left: 4px solid #dc2626;
}

.tag {
  @apply px-1.5 rounded-full text-[10px] font-semibold whitespace-nowrap;
}

.group-badge {
  @apply px-1.5 rounded-full text-[10px];
  background: #ddd6fe;
  color: #5b21b6;
}

.said {
  @apply border-1 border-amber-300 bg-amber-50 rounded px-2 py-1 text-xs text-amber-900;
}

.btn-plain {
  @apply px-3 py-1 border-1 border-slate-400 bg-white rounded text-sm hover:bg-slate-100;
}

.btn-main {
  @apply px-4 py-1 text-white rounded text-sm font-semibold;

  &:disabled {
    @apply opacity-50;
  }
}
</style>
